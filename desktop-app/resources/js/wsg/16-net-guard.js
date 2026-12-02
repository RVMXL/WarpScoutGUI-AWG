/* ═══ WSG · 16-net-guard — проверка сети при пустом скане (v2.8.5) ═══
   Идея заимствована у Throne (throneproj/Throne, src/scanner/WarpWorker.cpp):
   когда батч скана не получил ни одного ответа, нужно отличать «диапазон
   пуст / жёсткий фильтр» от «сеть недоступна» — иначе пользователь ругается
   на скан, а проблема в TCP-исходящих. Реализация: короткий TCP-коннект
   (ConnectAsync/TcpClient, /dev/tcp) к нескольким внешним целям; итог —
   тост + строка в логе скана. Скан это НЕ блокирует: проверка запускается
   ПОСЛЕ финализации пустого результата (fire-and-forget).
   Цели по умолчанию (запрос пользователя 2.8.5): НЕ 1.1.1.1 / 8.8.8.8 /
   9.9.9.9 — они из РФ часто недоступны (блокировки/троттлинг) и дали бы
   ложное «сеть умерла». Берём DNS Яндекса (77.88.8.8 / .88 / .7) и AliDNS
   (223.5.5.5) — стабильно доступны из РФ; список редактируемый (Настройки).
   Канал: warpscout команды TCP-ping не имеет, поэтому собственный чек:
   Windows — powershell -EncodedCommand (TcpClient; base64 UTF-16LE снимает
   все проблемы кавычек/метасимволов), Linux/macOS — bash /dev/tcp.
   Android — не выполняется (нет ни PowerShell, ни гарантированного bash
   в мосте; там «сеть есть/нет» решает сам warpscout). */
"use strict";

  const NG_KEY = "wsg.netGuard.v1";
  const NG_DEFAULT_TARGETS = "77.88.8.8:443,77.88.8.88:443,77.88.8.7:443,223.5.5.5:443";
  const NG_MAX_TARGETS = 8;      // больше — нет смысла, чек растёт по времени
  const NG_TCP_TIMEOUT_MS = 2500; // на цель; чек целиком — до ~10-12 с при 4-8 целях
  const NG_PS_TAIL_MS = 6000;    // запас EncodedCommand-скрипта сверх суммы целей

  const S_ng = { on: true, targets: NG_DEFAULT_TARGETS, running: false, lastTs: 0, lastText: "" };

  function loadNetGuard() {
    try {
      const j = JSON.parse(localStorage.getItem(NG_KEY) || "null");
      if (j && typeof j === "object") {
        S_ng.on = j.on !== false;
        if (typeof j.targets === "string" && j.targets.trim()) S_ng.targets = j.targets.trim();
        if (j.lastTs) { S_ng.lastTs = j.lastTs; S_ng.lastText = String(j.lastText || ""); }
      }
    } catch (e) {}
  }
  function saveNetGuard() {
    try {
      localStorage.setItem(NG_KEY, JSON.stringify({ on: S_ng.on, targets: S_ng.targets, lastTs: S_ng.lastTs, lastText: S_ng.lastText }));
    } catch (e) {}
  }

  /* чистая: «ip:port, ip:port» → [{ text, host, port }]. Разделители — запятая,
     точка с запятой и пробел; дубли убираются; мусор отбрасывается
     (parseEndpoint снимает скобки IPv6 и не пропускает shell-символы —
     список целей не может протащить инъекцию в сборку команды). */
  function netGuardParseTargets(str) {
    const out = [];
    const seen = new Set();
    const parts = String(str == null ? "" : str).split(/[,;\s]+/);
    for (let i = 0; i < parts.length && out.length < NG_MAX_TARGETS; i++) {
      const raw = parts[i].trim();
      if (!raw || seen.has(raw)) continue;
      const ep = parseEndpoint(raw);
      if (!ep) continue;
      seen.add(raw);
      out.push({ text: raw, host: ep.host, port: ep.port });
    }
    return out;
  }

  /* чистая: stdout чекера → { m, ok, rows:[{t,up}] }. Строки «цель \t ok|fail»;
     цель без ответа в отчёте (обрезка вывода, таймаут скрипта) = fail. */
  function netGuardParseOutput(text, expected) {
    const got = new Map();
    const lines = String(text == null ? "" : text).split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const m = /^(.*)[\t ](ok|fail)\s*$/i.exec(lines[i].trim());
      if (!m) continue;
      const t = m[1].trim();
      if (t && !got.has(t)) got.set(t, m[2].toLowerCase() === "ok");
    }
    const list = expected || [];
    const rows = [];
    let ok = 0;
    for (let i = 0; i < list.length; i++) {
      const up = got.has(list[i].text) ? got.get(list[i].text) : false;
      if (up) ok++;
      rows.push({ t: list[i].text, up: up });
    }
    return { m: list.length, ok: ok, rows: rows };
  }

  /* PowerShell-скрипт: цели — литералы в одинарных кавычках (там только
     [0-9A-Za-z.:\[\]-] после parseEndpoint, ' на всякий случай удваивается).
     IPv6-скобки снимаются; порт проверяется TryParse; результат — «цель\tok|fail». */
  function netGuardPsScript(targets) {
    const lit = targets.map((x) => "'" + String(x.text).replace(/'/g, "''") + "'").join(", ");
    return [
      "$out = New-Object System.Collections.Generic.List[string]",
      "$targets = @(" + lit + ")",
      "foreach ($t in $targets) {",
      "  $i = $t.LastIndexOf(':')",
      "  if ($i -lt 1) { $out.Add($t + \"`tfail\") | Out-Null; continue }",
      "  $h = $t.Substring(0, $i)",
      "  $p = 0",
      "  if (-not [int]::TryParse($t.Substring($i + 1), [ref]$p) -or $p -lt 1 -or $p -gt 65535) { $out.Add($t + \"`tfail\") | Out-Null; continue }",
      "  if ($h.StartsWith('[') -and $h.EndsWith(']')) { $h = $h.Substring(1, $h.Length - 2) }",
      "  $c = New-Object Net.Sockets.TcpClient",
      "  try { $ok = $c.ConnectAsync($h, $p).Wait(" + NG_TCP_TIMEOUT_MS + ") -and $c.Connected } catch { $ok = $false }",
      "  if ($ok) { $out.Add($t + \"`tok\") | Out-Null } else { $out.Add($t + \"`tfail\") | Out-Null }",
      "  $c.Dispose()",
      "}",
      "$out -join \"`n\"",
    ].join("\n");
  }

  // UTF-16LE → base64 (формат -EncodedCommand; charCode всегда ≤ 0xFFFF для ASCII-скрипта)
  function utf16leB64(s) {
    const str = String(s == null ? "" : s);
    const bytes = new Uint8Array(str.length * 2);
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      bytes[2 * i] = c & 255;
      bytes[2 * i + 1] = c >> 8;
    }
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  // сборка команды чека: SEC-5 — все входы в кавычках/литералах, цели прошли parseEndpoint
  function netGuardBuildCmd(targets) {
    if (IS_WIN) {
      return "powershell -NoProfile -NonInteractive -EncodedCommand " + utf16leB64(netGuardPsScript(targets));
    }
    // POSIX: nc -z -w 3 (BSD nc встроен в macOS, openbsd-nc обычен на Linux),
    // fallback — timeout 3 + bash /dev/tcp (coreutils). Голый /dev/tcp БЕЗ
    // таймаута не используем: на тихо дропающем хосте connect виснет системные
    // ~2 мин и чек «застревает» (проверено на TEST-NET адресе).
    const script = [
      "for t in " + targets.map((x) => shQuote(x.text)).join(" ") + "; do",
      "h=${t%:*}; p=${t##*:}; ok=0",
      "if command -v nc >/dev/null 2>&1; then nc -z -w 3 \"$h\" \"$p\" 2>/dev/null && ok=1",
      "elif command -v timeout >/dev/null 2>&1; then timeout 3 bash -c \"exec 3<>\\\"/dev/tcp/$h/$p\\\"\" 2>/dev/null && ok=1",
      "fi",
      "if [ \"$ok\" = 1 ]; then printf '%s\\tok\\n' \"$t\"; else printf '%s\\tfail\\n' \"$t\"; fi",
      "done",
    ].join("\n");
    return "bash -c " + shQuote(script);
  }

  function netGuardSummaryText(parsed) {
    if (parsed.ok >= parsed.m && parsed.m > 0) return tF("ng.04", { n: parsed.ok, m: parsed.m });
    if (parsed.ok > 0) return tF("ng.05", { n: parsed.ok, m: parsed.m });
    return tF("ng.06", { m: parsed.m });
  }

  // единый исполнитель: manual=true — кнопка «Проверить сейчас» (работает и при выключенном гарде)
  async function netGuardExecute(manual) {
    const targets = netGuardParseTargets(S_ng.targets);
    if (!targets.length) {
      if (manual) toast(t("ng.02e"), "err");
      return;
    }
    S_ng.running = true;
    try {
      let out = "";
      try {
        const res = await os().execCommand(netGuardBuildCmd(targets));
        out = (res && (res.stdout != null ? res.stdout : res.output)) || "";
      } catch (e) {
        throw new Error("exec: " + (e && e.message ? e.message : "failed"));
      }
      const parsed = netGuardParseOutput(out, targets);
      if (!parsed.m) throw new Error("no report");
      S_ng.lastTs = Date.now();
      S_ng.lastText = netGuardSummaryText(parsed);
      // тост + полный список в лог скана (detail не в тосте — слишком длинно)
      const kind = parsed.ok === parsed.m ? "info" : parsed.ok > 0 ? "warn" : "err";
      toast(S_ng.lastText, kind);
      const detail = parsed.rows.map((r) => r.t + (r.up ? " ok" : " fail")).join(", ");
      appendLog($("#scanLog"), "\n[GUI] " + t("ng.07") + " " + detail + "\n");
    } catch (e) {
      S_ng.lastTs = Date.now();
      S_ng.lastText = t("ng.08");
      toast(t("ng.08"), "warn");
      appendLog($("#scanLog"), "\n[GUI] " + t("ng.07") + " " + t("ng.08") + "\n");
    } finally {
      S_ng.running = false;
      saveNetGuard();
      renderNetGuardHint();
    }
  }

  // хук из финализации скана: только по факту пустого результата и при включённом гарде
  function netGuardRun() {
    if (!S_ng.on || S_ng.running) return;
    if (IS_MOCK || IS_ANDROID) return; // демо/Android — проверка не выполняется
    if (typeof os !== "function") return;
    netGuardExecute(false);
  }

  /* ── UI Настроек: чекбокс, поле целей, кнопка «Проверить сейчас» ── */
  function bindNetGuardUI() {
    loadNetGuard(); // сохранённые on/цели/последний результат — до первого рендера
    const cb = $("#setNetGuard");
    const inp = $("#setNetGuardTargets");
    if (cb) {
      cb.checked = S_ng.on;
      cb.addEventListener("change", () => { S_ng.on = cb.checked; saveNetGuard(); });
    }
    if (inp) {
      inp.value = S_ng.targets;
      inp.addEventListener("change", () => {
        const norm = netGuardParseTargets(inp.value).map((x) => x.text).join(",");
        if (norm) { S_ng.targets = norm; inp.value = norm; }
        else { inp.value = S_ng.targets; toast(t("ng.02e"), "err"); }
        saveNetGuard();
        renderNetGuardHint();
      });
    }
    const btn = $("#btnNetGuardTest");
    if (btn) btn.addEventListener("click", () => {
      if (S_ng.running) return;
      if (IS_MOCK || IS_ANDROID) { toast(t("ng.10d"), "warn"); return; }
      netGuardExecute(true);
    });
    renderNetGuardHint();
  }

  function renderNetGuardHint() {
    const el = $("#setNetGuardHint");
    if (!el) return;
    if (!S_ng.lastTs) { el.textContent = t("ng.09"); return; }
    el.textContent = fmtTime(S_ng.lastTs) + " · " + S_ng.lastText;
  }

  // v2.4.6: + валидаторы/санитайзеры (аудит-тесты и диагностика)
  // v2.8.0: + поток/автоподбор/банер GUI/mihomo-json (streamParseLine, streamEpToRow,
  //   streamDoneToResults, autoI1Candidates, bestBySpeedOf, pickRunBest, wsSupports,
  //   wsSupportsStream, guiParseTag, guiUpdFor, buildMihomoJson, finalizeScanResults)
  // v2.8.1: + качество строки «лучшего» (rowLossVal, betterEpRow — потери важнее пинга)
  window.__WSGUI = { S, syncStateFromInputs, syncInputsFromState, syncCfgFromInputs, syncCfgInputsFromState, runScan: () => runScan().catch((e) => console.error("runScan:", e)), buildScanCmd, buildScanArgs, parseExtraArgs, argPath, buildCheckCmd, buildI1Cmd, parseI1Output, finishI1, i1FromScan, checkWarpscout, bindProcEvents, restoreState, computePaths, buildConf, buildClashYaml, buildMihomoJson, buildWireSockConf, saveConf, parseReport, switchTab, parseConfText, applyImportedConf, applyImportedState, applyImportedPresets, applyFoundCmd, parseEndpoint, splitEpPort, safeVal, enumOf, clampInt, sanitizeScan, sanitizeCfg, sanitizeHistoryItem, sanitizeQcItem, sanitizePresets, csvSafe, isWgKey, validateAccountJson, normWinPath, isSameWinPath, isWinPathInside, migrateData, migrateAndroidLegacyData, confExportReady, defaultCfg, flushSave, histBestPing, openCompare, renderCmpBody, toggleCmp, fillCmpSelectors, exportTrendCsv, importAccount, registerHintFor, renderDataFolder, detectUdfJunction, repairUdfJunction, migrateLegacyData, applyDataRoot, exeDirName, exeFileName, resolveWarpscoutPath, wsCandidates, wsFileExists, wsDiagText, openWsFolder, updateWsFullPath, qrPagesFor, qrB64url, showConfQr, renderQrPage, endpointGroups, renderNodeFilterBadge, applyScanLock, setScanParamsLocked, normI1Store, isI1RawPacket, PRESETS, wsSupports31, scanProtoOf, awg31Args, wsParseTag, wsUpdFor, checkWsUpdate, renderWsUpd, wsSupports, wsSupportsStream, streamParseLine, streamEpToRow, streamDoneToResults, streamNum, autoI1Candidates, bestBySpeedOf, pickRunBest, rowLossVal, betterEpRow, finalizeScanResults, finishScanStream, guiParseTag, guiUpdFor, checkGuiUpdate, renderGuiUpd, loadHistory, retryHistory, argRawI1, netGuardRun, netGuardParseTargets, netGuardParseOutput, netGuardBuildCmd, loadNetGuard };
