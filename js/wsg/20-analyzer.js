/* ═══ WSG · 20-analyzer — анализатор .conf AmneziaWG / WireGuard (v2.9.0) ═══
   Порт src/core/analyzer.ts из limeflash/warpgen-amnezia (MIT) — сам он портирован
   из hoaxisr/awg-manager (frontend/src/lib/utils/awgConfAnalyzer.ts, MIT),
   который следует pumbax/awg-analyzer. Разбирает конфиг, определяет поколение
   AWG, распознаёт, что имитирует I1, считает оценку качества/скрытности/
   заметности для DPI и выдаёт поимённые проверки с подсказками «что усилить».
   Адаптация под наш стек: парсинг через существующий parseConfText (11-conf-qc),
   I1-значения предварительно канонизируются normI1Store (компактные формы
   «<b0x…>» и мультиблочные цепочки не ломают разбор), размер цепочки —
   awgChainCheck (19-awg-meta), все тексты — через словарь i18n (an.*), поэтому
   отчёт двуязычный. Ничего не отправляется в сеть — анализ локальный.
   UI: карточка «Анализатор конфига» на вкладке «Конфиг»; после импорта .conf
   открытый отчёт обновляется сам (analyzerAutoRefresh). */
"use strict";

  const AN = { last: null, open: false };

  /* ───────── разбор I1 ───────── */

  /* распознавание имитируемого протокола по hex-payload первого <b>-тега */
  function awgDetectI1ProtocolFromHex(hex) {
    if (!hex) return "Unknown";
    const h = String(hex).toLowerCase();
    if (/^16030[0-3]/.test(h)) return "TLS";
    if (/^16fefd/.test(h) || /^16feff/.test(h)) return "DTLS";
    const knownQuic = ["00000001", "6b3343cf", "ff00001d", "ff00001e"];
    if (h.length >= 10) {
      const fb = parseInt(h.substring(0, 2), 16);
      const ver = h.substring(2, 10);
      if (fb >= 0xc0 && fb <= 0xef && (knownQuic.indexOf(ver) !== -1 || h.startsWith("c0000"))) return "QUIC";
    }
    const sipHex = ["494e56495445", "5245474953544552", "4f5054494f4e53", "4d455353414745", "5355425343524942", "4e4f54494659", "535542"];
    for (const s of sipHex) if (h.startsWith(s)) return "SIP";
    if (/^[0-9a-f]{4}01[02]0000[12]/.test(h)) return "DNS";
    if (h.startsWith("474554") || h.startsWith("504f5354") || h.startsWith("48545450")) return "HTTP";
    if (h.startsWith("0001") && h.indexOf("2112a442") !== -1) return "STUN";
    return "Custom";
  }

  /* разбор CPS-строки I1 с тегами <b 0x…> <r N> <rc N> <t> <c> (+<rd|dz|d|ds>)
     — вход канонизируется normI1Store, поэтому компактные формы не ломают разбор */
  function awgParseI1(i1) {
    const r = {
      tags: [], firstTag: null, hexData: "", rTagSizes: [], totalRBytes: 0,
      hasT: false, hasC: false, hasRc: false, firstByte: null, firstByteOk: true,
      startsWithB: false, errors: [], protocol: "Unknown",
    };
    const s = typeof normI1Store === "function" ? normI1Store(i1) : String(i1 == null ? "" : i1);
    const tagRe = /<(\w+)(?:\s+([^>]*))?>/g;
    let m;
    while ((m = tagRe.exec(s)) !== null) {
      const tag = m[1].toLowerCase();
      const arg = (m[2] || "").trim();
      r.tags.push({ tag, arg });
      if (tag === "b") {
        const hex = arg.match(/0x([0-9a-fA-F]+)/);
        if (hex) r.hexData = hex[1].toLowerCase();
      } else if (tag === "r") {
        const n = parseInt(arg, 10);
        if (!Number.isNaN(n)) { r.rTagSizes.push(n); r.totalRBytes += n; }
      } else if (tag === "rc") r.hasRc = true;
      else if (tag === "t") r.hasT = true;
      else if (tag === "c") r.hasC = true;
    }
    if (!r.tags.length) return r;
    r.firstTag = r.tags[0].tag;
    r.startsWithB = r.firstTag === "b";
    if (!r.startsWithB) r.errors.push({ k: "an.i1err.first" });
    for (const n of r.rTagSizes) {
      if (n >= 1000) r.errors.push({ k: "an.i1err.r", v: { n: n } });
    }
    if (r.hasC) r.errors.push({ k: "an.i1err.c" });
    r.protocol = awgDetectI1ProtocolFromHex(r.hexData);
    if (r.hexData.length >= 2) {
      const fb = parseInt(r.hexData.substring(0, 2), 16);
      r.firstByte = fb;
      if (r.protocol === "QUIC") {
        r.firstByteOk = fb >= 0xc0 && fb <= 0xef;
        if (!r.firstByteOk) r.errors.push({ k: "an.i1err.fbq", v: { x: fb.toString(16) } });
      } else if (r.protocol === "TLS" || r.protocol === "DTLS") {
        r.firstByteOk = fb === 0x16;
        if (!r.firstByteOk) r.errors.push({ k: "an.i1err.fbt", v: { x: fb.toString(16), p: r.protocol } });
      }
    }
    return r;
  }

  function awgIfaceStr(o, key, def) {
    const v = o[key.toLowerCase()];
    return (v === undefined || v === null ? "" : String(v)).trim() || (def || "");
  }
  function awgIfaceInt(o, key, def) {
    const v = o[key.toLowerCase()];
    if (v === undefined || v === null || v === "") return def === undefined ? null : def;
    const n = parseInt(v, 10);
    return Number.isNaN(n) ? (def === undefined ? null : def) : n;
  }
  function awgIfaceHas(o, key) {
    return o[key.toLowerCase()] !== undefined;
  }
  const AWG_B64_KEY_RE = /^[A-Za-z0-9+/]{43}=?$/;

  function awgProtocolFromI1(iface) {
    const i1 = awgIfaceStr(iface, "i1");
    if (!i1) return null;
    if (/<\s*b\b/i.test(i1) || /<[A-Za-z]/.test(i1)) return awgParseI1(i1).protocol;
    const hex = i1.replace(/[^0-9a-f]/gi, "");
    if (hex.length >= 4) return awgDetectI1ProtocolFromHex(hex);
    return "Custom";
  }

  function awgCpsLabel(iface) {
    const chain = ["i1", "i2", "i3", "i4", "i5"].map((k) => awgIfaceStr(iface, k)).filter(Boolean).length;
    if (!chain) return { k: "an.cps.none" };
    return chain <= 1 ? { k: "an.cps.i1" } : { k: "an.cps.chain", v: { n: chain } };
  }

  const AWG3_KEYS = ["headerprotectionkey", "contentpaddingaddition", "rekeyaftertime", "rekeytimeout",
    "rejectaftertime", "keepalivetimeout", "maxhandshakeattempts", "randomtrailers", "disablecookies"];

  /* определение поколения AWG (наши имена: WG / 1.0 / 1.5 / 2.0 / 3.1) */
  function awgDetectVersion(iface) {
    const proto = awgProtocolFromI1(iface);
    const knownProto = proto && proto !== "Unknown" ? proto : null;

    // 3.1 перекрывает всё: параметры устройства лежат поверх обфускации 1.x/2.0
    if (AWG3_KEYS.some((k) => awgIfaceStr(iface, k) !== "")) {
      const hp = awgIfaceStr(iface, "headerprotectionkey") !== "";
      return {
        ver: "awg31",
        nameKey: "an.ver.v31",
        descKey: hp ? "an.vd.v31hp" : "an.vd.v31t",
        obfLevel: hp ? { k: "an.cps.hp" } : awgCpsLabel(iface),
        protocol: knownProto,
      };
    }

    const Jc = awgIfaceInt(iface, "jc", 0) || 0;
    const S1 = awgIfaceInt(iface, "s1", 0) || 0;
    const S2 = awgIfaceInt(iface, "s2", 0) || 0;
    const i1Present = !!awgIfaceStr(iface, "i1");
    const hasS3 = awgIfaceHas(iface, "s3");
    const hasS4 = awgIfaceHas(iface, "s4");
    // дефолты 1–4 (как в апстриме parseH(...,def)): отсутствующие H считаем дефолтными —
    // иначе голый WireGuard не детектируется как WireGuard
    const hs = [awgParseHValue(awgIfaceStr(iface, "h1") || "1"), awgParseHValue(awgIfaceStr(iface, "h2") || "2"),
      awgParseHValue(awgIfaceStr(iface, "h3") || "3"), awgParseHValue(awgIfaceStr(iface, "h4") || "4")];
    const headersHaveRanges = hs.some((h) => h.isRange);
    const headersDefault = !headersHaveRanges && hs[0].val === 1 && hs[1].val === 2 && hs[2].val === 3 && hs[3].val === 4;

    if ((!awgIfaceHas(iface, "jc") || Jc === 0) && (!awgIfaceHas(iface, "s1") || (S1 === 0 && S2 === 0)) && headersDefault && !i1Present) {
      return { ver: "wg", nameKey: "an.ver.wg", descKey: "an.vd.wg", obfLevel: null, protocol: null };
    }
    if ((hasS3 || hasS4) && headersHaveRanges) {
      return {
        ver: "awg20",
        nameKey: "an.ver.v20",
        descKey: i1Present && knownProto ? "an.vd.v20p" : "an.vd.v20",
        descVars: i1Present && knownProto ? { p: knownProto } : null,
        obfLevel: awgCpsLabel(iface),
        protocol: i1Present && knownProto ? knownProto : null,
      };
    }
    if (i1Present) {
      return {
        ver: "awg15",
        nameKey: "an.ver.v15",
        descKey: knownProto ? "an.vd.v15p" : "an.vd.v15c",
        descVars: knownProto ? { p: knownProto } : null,
        obfLevel: awgCpsLabel(iface),
        protocol: knownProto,
      };
    }
    if (Jc > 0) {
      return { ver: "awg10", nameKey: "an.ver.v10", descKey: "an.vd.v10", obfLevel: { k: "an.cps.jc" }, protocol: null };
    }
    return { ver: "awg10", nameKey: "an.ver.v10", descKey: "an.vd.v10min", obfLevel: { k: "an.cps.min" }, protocol: null };
  }

  /* ───────── проверки ───────── */

  function awgAddCheck(out, cat, title, status, value, detail, pts, max) {
    out.push({ cat, title, status, value, detail, pts, max });
  }

  function awgRunChecks(iface, peer, version) {
    const out = [];
    const CAT_KEYS = { keys: "an.cat.keys", junk: "an.cat.junk", pad: "an.cat.pad", heads: "an.cat.heads", cps: "an.cat.cps", mtu: "an.cat.mtu" };

    // ключи
    const priv = awgIfaceStr(iface, "privatekey");
    const privOk = AWG_B64_KEY_RE.test(priv);
    awgAddCheck(out, CAT_KEYS.keys, "an.t.priv", privOk ? "pass" : "fail",
      privOk ? priv.slice(0, 12) + "…" : { k: "an.v.absent" },
      { k: privOk ? "an.d.priv.ok" : "an.d.priv.fail" }, privOk ? 10 : 0, 10);
    const pub = awgIfaceStr(peer, "publickey");
    const pubOk = AWG_B64_KEY_RE.test(pub);
    awgAddCheck(out, CAT_KEYS.keys, "an.t.pub", pubOk ? "pass" : "fail",
      pubOk ? pub.slice(0, 12) + "…" : { k: "an.v.absent" },
      { k: pubOk ? "an.d.pub.ok" : "an.d.pub.fail" }, pubOk ? 8 : 0, 8);
    const psk = awgIfaceStr(peer, "presharedkey");
    const pskOk = AWG_B64_KEY_RE.test(psk);
    awgAddCheck(out, CAT_KEYS.keys, "an.t.psk", pskOk ? "pass" : "warn",
      pskOk ? psk.slice(0, 12) + "…" : { k: "an.v.nopsk" },
      { k: pskOk ? "an.d.psk.ok" : "an.d.psk.warn" }, pskOk ? 6 : 2, 6);

    // junk-пакеты
    const Jc = awgIfaceInt(iface, "jc", null);
    const Jmin = awgIfaceInt(iface, "jmin", null);
    const Jmax = awgIfaceInt(iface, "jmax", null);
    const jcGood = Jc !== null && Jc >= 3 && Jc <= 10;
    awgAddCheck(out, CAT_KEYS.junk, "an.t.jc", Jc === null ? "fail" : Jc === 0 ? "warn" : jcGood ? "pass" : "warn",
      Jc === null ? { k: "an.v.unset" } : String(Jc),
      Jc === null ? { k: "an.d.jc.null" } : Jc === 0 ? { k: "an.d.jc.zero" }
        : jcGood ? { k: "an.d.jc.good", v: { v: Jc } } : Jc > 10 ? { k: "an.d.jc.many", v: { v: Jc } } : { k: "an.d.jc.few", v: { v: Jc } },
      Jc === null || Jc === 0 ? 0 : jcGood ? 8 : 4, 8);
    if (Jc !== null && Jc > 0) {
      const jminOk = Jmin !== null && Jmin >= 10 && Jmin <= 500;
      const jmaxOk = Jmax !== null && Jmax >= (Jmin || 0) && Jmax <= 1280;
      const rangeOk = jminOk && jmaxOk && (Jmax || 0) - (Jmin || 0) >= 30;
      awgAddCheck(out, CAT_KEYS.junk, "an.t.jmm", rangeOk ? "pass" : jminOk && jmaxOk ? "warn" : "fail",
        Jmin !== null && Jmax !== null ? Jmin + "–" + Jmax : { k: "an.v.unset" },
        Jmin === null || Jmax === null ? { k: "an.d.jmm.null" }
          : !jmaxOk ? { k: "an.d.jmm.max", v: { v: Jmax } }
          : !jminOk ? { k: "an.d.jmm.min", v: { v: Jmin } }
          : (Jmax - Jmin < 30) ? { k: "an.d.jmm.narrow" } : { k: "an.d.jmm.ok", v: { a: Jmin, b: Jmax } },
        rangeOk ? 6 : jminOk && jmaxOk ? 3 : 0, 6);
    }

    // S1/S2 (+S3/S4)
    const S1 = awgIfaceInt(iface, "s1", null);
    const S2 = awgIfaceInt(iface, "s2", null);
    const S3 = awgIfaceInt(iface, "s3", null);
    const S4 = awgIfaceInt(iface, "s4", null);
    for (const ent of [["s1", S1, "an.t.s1"], ["s2", S2, "an.t.s2"]]) {
      const key = ent[0], val = ent[1], title = ent[2];
      const ok = val !== null && val >= 0 && val <= 64;
      const K = key.toUpperCase();
      awgAddCheck(out, CAT_KEYS.pad, title, val === null ? "info" : val === 0 ? "warn" : ok ? "pass" : "warn",
        val === null ? { k: "an.v.unset" } : String(val),
        val === null ? { k: "an.d.s.null", v: { k: K } }
          : val === 0 ? { k: "an.d.s.zero", v: { k: K } }
          : ok ? { k: "an.d.s.ok", v: { k: K, v: val } } : { k: "an.d.s.bad", v: { k: K, v: val } },
        val === null ? 1 : val === 0 ? 0 : ok ? 6 : 3, 6);
    }
    if (S1 !== null && S2 !== null && S1 + 56 === S2) {
      awgAddCheck(out, CAT_KEYS.pad, "an.t.sconf", "fail", "S1=" + S1 + " S2=" + S2,
        { k: "an.d.sconf", v: { a: S1 + 56, b: S2 } }, 0, 0);
    }
    if (S3 !== null || S4 !== null) {
      const ok = S3 !== null && S3 >= 0 && S3 <= 64 && S4 !== null && S4 >= 0 && S4 <= 64;
      awgAddCheck(out, CAT_KEYS.pad, "an.t.s34", ok ? "pass" : "warn",
        "S3=" + (S3 === null ? "—" : S3) + " S4=" + (S4 === null ? "—" : S4),
        { k: "an.d.s34" }, ok ? 4 : 2, 4);
    }

    // v2.9.1 (Docs): при RandomTrailers рекомендованы одинаковые S1=S2=S3=S4
    if (awgIfaceStr(iface, "randomtrailers").toLowerCase() === "on"
        && S1 !== null && S2 !== null && S3 !== null && S4 !== null
        && new Set([S1, S2, S3, S4]).size > 1) {
      awgAddCheck(out, CAT_KEYS.pad, "an.t.rt", "info", "—", { k: "an.d.rt.unequal" }, 0, 0);
    }

    // v2.9.1 (Docs AmneziaWG): HeaderProtectionKey — 32-байтный base64-ключ AWG 3.1
    const hpKey = awgIfaceStr(iface, "headerprotectionkey");

    // магические заголовки
    const hs = [awgParseHValue(awgIfaceStr(iface, "h1")), awgParseHValue(awgIfaceStr(iface, "h2")),
      awgParseHValue(awgIfaceStr(iface, "h3")), awgParseHValue(awgIfaceStr(iface, "h4"))];
    const hasAllH = hs.every((h) => h.raw !== null);
    const haveRanges = hs.some((h) => h.isRange);
    const vals = hs.map((h) => h.val).filter((v) => v !== null);
    const defaultH = !haveRanges && vals.length === 4 && vals[0] === 1 && vals[1] === 2 && vals[2] === 3 && vals[3] === 4;
    const uniqueH = hasAllH && new Set(vals).size === 4;
    const display = hasAllH ? hs.map((h) => (h.isRange && h.raw ? h.raw : h.val)).join(" / ") : "";
    let hStatus, hPts, hDetail;
    if (!hasAllH) { hStatus = "warn"; hPts = 0; hDetail = { k: "an.d.h.unset" }; }
    else if (defaultH && hpKey) { hStatus = "pass"; hPts = 10; hDetail = { k: "an.d.h.hpstd" }; } // v2.9.1: Docs — HP с рекомендованными стандартными H
    else if (defaultH) { hStatus = "fail"; hPts = 0; hDetail = { k: "an.d.h.default" }; }
    else if (!uniqueH) { hStatus = "fail"; hPts = 0; hDetail = { k: "an.d.h.dup" }; }
    else if (haveRanges) { hStatus = "pass"; hPts = 12; hDetail = { k: "an.d.h.ranges" }; }
    else { hStatus = "pass"; hPts = 10; hDetail = { k: "an.d.h.unique" }; }
    awgAddCheck(out, CAT_KEYS.heads, "an.t.h", hStatus, display || { k: "an.v.unset" }, hDetail, hPts, 12);
    if (hasAllH && uniqueH && !defaultH && !haveRanges) {
      const small = vals.filter((h) => h < 5);
      if (small.length) {
        awgAddCheck(out, CAT_KEYS.heads, "an.t.hsmall", "warn", small.join(", "), { k: "an.d.hsmall" }, 0, 0);
      }
    }

    // v2.9.1 (Docs): «диапазоны H1–H4 не должны пересекаться между собой»
    if (hasAllH) {
      const ivs = hs.map(awgHInterval);
      const bad = [];
      for (let i = 0; i < 4 && bad.length < 4; i++) {
        if (!ivs[i]) continue;
        for (let j = i + 1; j < 4; j++) {
          if (!ivs[j]) continue;
          if (ivs[i][0] <= ivs[j][1] && ivs[j][0] <= ivs[i][1]) bad.push("H" + (i + 1) + "↔H" + (j + 1));
        }
      }
      if (bad.length) {
        awgAddCheck(out, CAT_KEYS.heads, "an.t.hoverlap", "fail", bad.join(", "), { k: "an.d.hoverlap" }, 0, 0);
      }
    }

    // v2.9.1 (Docs AmneziaWG, 3.1): ключ HP валиден; nonce — первые 12 байт
    // префикса Sx → заданные S1–S4 должны быть ≥ 12; с HP рекомендованы
    // стандартные H1–H4=1..4 (ветка defaultH+hpKey выше)
    if (hpKey) {
      const hpOk = AWG_B64_KEY_RE.test(hpKey);
      awgAddCheck(out, CAT_KEYS.heads, "an.t.hp", hpOk ? "pass" : "warn",
        hpOk ? hpKey.slice(0, 12) + "…" : { k: "an.v.set" },
        hpOk ? { k: "an.d.hp.ok" } : { k: "an.d.hp.badkey" }, hpOk ? 4 : 1, 4);
      if (hasAllH && !defaultH) {
        awgAddCheck(out, CAT_KEYS.heads, "an.t.hpcusth", "info", "—", { k: "an.d.hp.custh" }, 0, 0);
      }
      const sVals = [S1, S2, S3, S4];
      const setS = sVals.filter((v) => v !== null);
      if (!setS.length) {
        awgAddCheck(out, CAT_KEYS.heads, "an.t.hps", "warn", "—", { k: "an.d.hp.nos" }, 0, 0);
      } else {
        const smallS = sVals.filter((v) => v !== null && v < 12);
        if (smallS.length) {
          awgAddCheck(out, CAT_KEYS.heads, "an.t.hps", "warn", smallS.join(", "), { k: "an.d.hp.small" }, 0, 0);
        } else if (setS.length < 4) {
          awgAddCheck(out, CAT_KEYS.heads, "an.t.hps", "warn", "—", { k: "an.d.hp.part" }, 0, 0);
        }
      }
    }

    // CPS / I1
    const I1 = awgIfaceStr(iface, "i1");
    const chain = ["i1", "i2", "i3", "i4", "i5"].map((k) => awgIfaceStr(iface, k)).filter(Boolean).length;
    awgAddCheck(out, CAT_KEYS.cps, "an.t.i1", I1 ? "pass" : "info",
      I1 ? (version.protocol || { k: "an.v.set" }) : { k: "an.v.unset" },
      I1 ? { text: (version.protocol
          ? tF("an.d.i1.setp", { p: version.protocol })
          : t("an.d.i1.set")) + (chain > 1 ? tF("an.d.i1.chain", { n: chain }) : "") }
         : version.ver === "awg20" ? { k: "an.d.i1.none20" } : { k: "an.d.i1.none" },
      I1 ? 12 : 0, 12);
    if (I1) {
      for (const e of awgParseI1(I1).errors) {
        awgAddCheck(out, CAT_KEYS.cps, "an.t.i1err", "warn", "—", e, 0, 0);
      }
    }
    if (chain > 0) {
      const size = awgChainCheck({ i1: I1, i2: awgIfaceStr(iface, "i2"), i3: awgIfaceStr(iface, "i3"), i4: awgIfaceStr(iface, "i4"), i5: awgIfaceStr(iface, "i5") });
      awgAddCheck(out, CAT_KEYS.cps, "an.t.chain", size.ok ? "pass" : "fail", size.bytes + " / " + size.limit + " B",
        { k: size.ok ? "an.d.chain.ok" : "an.d.chain.fail", v: { b: size.bytes, l: size.limit } }, size.ok ? 3 : 0, 3);
    }

    // MTU
    const mtu = awgIfaceInt(iface, "mtu", null);
    const ceiling = awgMtuCeiling(version.ver);
    const verName = t(version.nameKey);
    if (mtu !== null) {
      const ok = mtu > 0 && mtu <= ceiling;
      awgAddCheck(out, CAT_KEYS.mtu, "an.t.mtu", ok ? "pass" : "warn", String(mtu),
        ok ? { k: "an.d.mtu.ok", v: { v: mtu, ver: verName, c: ceiling } }
           : { k: "an.d.mtu.bad", v: { v: mtu, ver: verName, c: ceiling } },
        ok ? 4 : 1, 4);
    } else {
      awgAddCheck(out, CAT_KEYS.mtu, "an.t.mtu", "info", { k: "an.v.unset" },
        { k: "an.d.mtu.unset", v: { c: ceiling, ver: verName } }, 1, 4);
    }
    return out;
  }

  /* ───────── оценки ───────── */

  function awgCalcScores(checks, iface, version) {
    const tp = checks.reduce((a, c) => a + c.pts, 0);
    const mp = checks.reduce((a, c) => a + c.max, 0);
    const total = mp > 0 ? Math.round((tp / mp) * 100) : 0;
    let dpi = 95;
    if (version.ver === "awg31") dpi -= 70;
    else if (version.ver === "awg20") dpi -= 55;
    else if (version.ver === "awg15") dpi -= 40;
    else if (version.ver === "awg10") dpi -= 25;
    // wg — без скидки: голый WireGuard заметнее всего
    if ((awgIfaceInt(iface, "jc", 0) || 0) >= 3) dpi -= 10;
    const h = [1, 2, 3, 4].map((i) => awgIfaceInt(iface, "h" + i, i) || i);
    if (!(h[0] === 1 && h[1] === 2 && h[2] === 3 && h[3] === 4)) dpi -= 5;
    dpi = Math.max(3, Math.min(92, dpi));
    return { total, dpi, stealth: Math.round(100 - dpi * 0.75) };
  }

  function awgDpiLabel(dpi) {
    return dpi <= 20 ? "low" : dpi <= 45 ? "med" : "high";
  }

  /* подсказки «что усилить» (с ключами i18n; ошибки I1 — готовые тексты) */
  function awgUpgradeHints(iface, version) {
    const hints = [];
    const i1 = awgIfaceStr(iface, "i1");
    if (i1) for (const e of awgParseI1(i1).errors) hints.push({ e });
    switch (version.ver) {
      case "wg": hints.push({ k: "an.hint.wg" }); break;
      case "awg10":
        hints.push({ k: "an.hint.v10a" }, { k: "an.hint.v10b" });
        break;
      case "awg15":
        hints.push({ k: "an.hint.v15" });
        break;
      case "awg20":
        if (!i1) hints.push({ k: "an.hint.v20i1" });
        hints.push({ k: "an.hint.v20hp" });
        break;
      case "awg31": break;
    }
    return hints;
  }

  /* ───────── сборка отчёта ───────── */

  /* полный анализ сырого текста .conf; бросает Error с уже переведённым текстом */
  function awgAnalyzeText(raw) {
    const text = String(raw == null ? "" : raw);
    if (!text.trim()) throw new Error(t("an.card.empty"));
    const c = parseConfText(text);
    const iface = c.interface || {};
    const peer = c.peer || {};
    if (!iface.privatekey && text.indexOf("[Interface]") === -1) throw new Error(t("an.card.noiface"));
    const version = awgDetectVersion(iface);
    const checks = awgRunChecks(iface, peer, version);
    const scores = awgCalcScores(checks, iface, version);
    const summary = [{ label: t("an.sum.profile"), value: t(version.nameKey), desc: t(version.descKey, version.descVars || {}) }];
    if (version.obfLevel) summary.push({ label: t("an.sum.obf"), value: tF(version.obfLevel.k, version.obfLevel.v || {}) });
    if (version.protocol) summary.push({ label: t("an.sum.i1"), value: version.protocol });
    const ep = awgIfaceStr(peer, "endpoint");
    if (ep) summary.push({ label: t("an.sum.endpoint"), value: ep });
    const jc = awgIfaceInt(iface, "jc", null);
    if (jc !== null) summary.push({ label: t("an.sum.jc"), value: String(jc) });
    const s34 = [awgIfaceStr(iface, "s3"), awgIfaceStr(iface, "s4")].filter(Boolean).join(" / ");
    if (s34) summary.push({ label: t("an.sum.s34"), value: s34 });
    const hraw = ["h1", "h2", "h3", "h4"].map((k) => awgIfaceStr(iface, k)).filter(Boolean);
    if (hraw.length) summary.push({ label: t("an.sum.h"), value: hraw.join(" · ") });
    const mtu = awgIfaceInt(iface, "mtu", null);
    if (mtu !== null) summary.push({ label: t("an.sum.mtu"), value: String(mtu) });
    const dpiL = awgDpiLabel(scores.dpi);
    return { version, checks, scores, camoKey: "an.camo." + dpiL, hints: awgUpgradeHints(iface, version), summary };
  }

  /* анализ текущего предпросмотра (buildConf) */
  function awgAnalyzeCurrent() {
    return awgAnalyzeText(buildConf());
  }

  /* ───────── рендер (карточка «Анализатор конфига» на вкладке «Конфиг») ───────── */

  function anScoreColor(v) {
    return v >= 75 ? "var(--ok)" : v >= 45 ? "var(--warn)" : "var(--err)";
  }
  function anStatusColor(s) {
    return s === "pass" ? "var(--ok)" : s === "warn" ? "var(--warn)" : s === "fail" ? "var(--err)" : "var(--text-dim)";
  }
  function anStatusIcon(s) {
    return s === "pass" ? "✓" : s === "warn" ? "!" : s === "fail" ? "✗" : "i";
  }
  function awgVal(v) {
    if (typeof v === "object" && v !== null) {
      if (v.k) return tF(v.k, v.v || {});
      if (v.text) return String(v.text);
    }
    return String(v);
  }

  function awgRenderReport(res) {
    const s = res.scores;
    const badges = [];
    const dpiColor = s.dpi <= 20 ? "var(--ok)" : s.dpi <= 45 ? "var(--warn)" : "var(--err)";
    const dpiCamoId = "an.camo." + awgDpiLabel(s.dpi); // динамический ключ (проверка статик-текстов не задевает)
    badges.push('<span class="mono-badge" style="color:' + anScoreColor(s.total) + ';border-color:' + anScoreColor(s.total) + '">' + esc(t("an.score.total")) + ": " + s.total + "/100</span>");
    badges.push('<span class="mono-badge" style="color:' + anScoreColor(s.stealth) + ';border-color:' + anScoreColor(s.stealth) + '">' + esc(t("an.score.stealth")) + ": " + s.stealth + " (" + esc(t(res.camoKey)) + ")</span>");
    badges.push('<span class="mono-badge" style="color:' + dpiColor + ';border-color:' + dpiColor + '">' + esc(t("an.score.dpi")) + ": " + s.dpi + " (" + esc(t(dpiCamoId)) + ")</span>");
    const summary = res.summary
      .map((x) => '<div style="display:flex;gap:8px;flex-wrap:wrap"><span style="color:var(--text-dim);min-width:130px">' + esc(x.label) + ':</span><span>' + esc(x.value) + "</span></div>")
      .join("");
    const desc = res.summary.length && res.summary[0].desc
      ? '<p class="hint" style="margin:4px 0 0">' + esc(res.summary[0].desc) + "</p>"
      : "";
    const checks = res.checks
      .map((c) => {
        const col = anStatusColor(c.status);
        return '<div style="border-left:3px solid ' + col + ';background:var(--bg-input);border-radius:0 6px 6px 0;padding:6px 10px;margin:6px 0">' +
          '<div style="display:flex;gap:8px;align-items:baseline;flex-wrap:wrap">' +
            '<span style="color:' + col + ';font-weight:700">' + anStatusIcon(c.status) + "</span>" +
            "<span>" + esc(t(c.cat)) + " · <b>" + esc(t(c.title)) + "</b></span>" +
            '<span class="mono-badge">' + esc(awgVal(c.value)) + "</span>" +
            '<span class="mono-badge">+' + c.pts + "/" + c.max + "</span>" +
          "</div>" +
          '<div style="color:var(--text-dim);font-size:12px;margin-top:3px">' + esc(awgVal(c.detail)) + "</div>" +
        "</div>";
      })
      .join("");
    const hints = res.hints.length
      ? '<div style="margin-top:10px"><b>' + esc(t("an.hints.title")) + ":</b><ul style=\"margin:6px 0 0;padding-left:20px\">" +
        res.hints.map((h) => "<li>" + esc(h.e ? tF(h.e.k, h.e.v || {}) : tF(h.k, h.v || {})) + "</li>").join("") +
        "</ul></div>"
      : "";
    return '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px">' + badges.join("") + "</div>" +
      '<div style="display:flex;flex-direction:column;gap:2px">' + summary + "</div>" + desc +
      '<div style="margin-top:10px">' + checks + "</div>" + hints;
  }

  function renderAnalyzerReport() {
    const body = $("#analyzerBody");
    if (!body) return;
    let res;
    try {
      res = awgAnalyzeCurrent();
    } catch (e) {
      body.innerHTML = '<p class="hint">' + esc(e && e.message ? e.message : String(e)) + "</p>";
      body.classList.remove("hidden");
      const idle = $("#analyzerIdle");
      if (idle) idle.classList.add("hidden");
      AN.last = null;
      AN.open = true;
      return;
    }
    AN.last = res;
    AN.open = true;
    body.innerHTML = awgRenderReport(res);
    body.classList.remove("hidden");
    const idle = $("#analyzerIdle");
    if (idle) idle.classList.add("hidden");
  }

  /* перерисовать открытый отчёт (смена языка, импорт .conf); закрытую карточку не трогаем */
  function analyzerRerender() {
    if (!AN.open) return;
    renderAnalyzerReport();
  }
  /* после импорта/правок: открытый отчёт пересчитывается молча */
  function analyzerAutoRefresh() {
    if (!AN.open || !AN.last) return;
    renderAnalyzerReport();
  }

  function bindAnalyzerUI() {
    const btn = $("#btnAnalyzerRun");
    if (btn) btn.addEventListener("click", () => {
      try {
        renderAnalyzerReport();
        toast(t("an.toasts.ok"), "ok");
      } catch (e) {
        toast(tF("an.toasts.err", { err: e && e.message ? e.message : String(e) }), "err");
      }
    });
    const hr = $("#btnHranges");
    if (hr) hr.addEventListener("click", () => {
      if (S.cfg.ver !== "awg20" && S.cfg.ver !== "awg31") { toast(t("an.h.gen.only20"), "warn"); return; }
      const r = awgRandomHRanges();
      S.cfg.obf.h1 = r[0]; S.cfg.obf.h2 = r[1]; S.cfg.obf.h3 = r[2]; S.cfg.obf.h4 = r[3];
      syncCfgInputsFromState();
      renderConf();
      persist();
      toast(t("an.h.gen.done"), "ok");
    });
    const hp = $("#btnGenHpk");
    if (hp) hp.addEventListener("click", () => {
      S.cfg.obf.hpk = awgGenHpKey();
      syncCfgInputsFromState();
      renderConf();
      persist();
      toast(t("an.hpk.done"), "ok");
    });
  }

  /* экспорт чистых функций порта — диагностика/тесты (v2.9.0) */
  Object.assign(window.__WSGUI, {
    quicAvailable, quicGenerateMask,
    buildI1DnsResponse, buildI1Stun, buildI1Ntp, buildI1Dtls,
    I1_CAPTURE_MASKS, I1_DEFAULT_MASKS, I1_PRESETS, i1LibBuild, i1LibFillSelect,
    awgPatternBytes, awgChainSize, awgChainCheck, awgS1S2Conflict, awgRandomHRanges,
    awgParseHValue, awgHInterval, awgMtuCeiling, awgGenHpKey,
    awgDetectI1ProtocolFromHex, awgParseI1, awgDetectVersion, awgRunChecks,
    awgCalcScores, awgDpiLabel, awgUpgradeHints, awgAnalyzeText, awgAnalyzeCurrent,
    awgRenderReport, renderAnalyzerReport, analyzerRerender, analyzerAutoRefresh, bindI1GenUI,
  });
