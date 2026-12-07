/* ═══ WSG · 13-form-paths — модуль монолита app.js (нарезка ARCH-1, v2.6.0) ═══
   Источник: app.js (был монолит ~6957 строк), диапазон строк 5590–6054.
   Файлы js/wsg/*.js загружаются index.html строго по номеру — порядок
   объявлений оригинала сохранён; классические script-теги разделяют общую
   глобальную область видимости (как тело одной IIFE).
   v2.6.0: поведенческих изменений НЕТ (байт-в-байт реконструкция + 50 юнит-тестов). */
"use strict";

  /* ───────── синхронизация формы ↔ состояние ───────── */
  /* ── v2.6.4 (запрос пользователя): живой индикатор фильтров узлов.
     Раньше в шапке карточки «Фильтры узлов» висела статичная надпись
     «DME исключён» — она показывалась ВСЕГДА, даже когда DME убирали из
     исключений. Теперь бейдж отражает АКТИВНЫЕ фильтры в реальном времени:
     «✗ DME» — исключённые узлы, «✓ HEL» — «только узлы», страны — с пометкой;
     нет активных фильтров — бейдж скрыт. Компактно (ellipsis), полный текст
     в title. Вызывается из updateCmdPreview — то есть на любое изменение
     полей скана (input/change/пресеты/applyFoundCmd/init/смена языка). ── */
  function renderNodeFilterBadge() {
    const el = document.getElementById("nodeFilterBadge");
    if (!el) return;
    const s = S.scan;
    const exN = String(s.exclNode || "").trim();
    const exC = String(s.exclCountry || "").trim();
    const onN = String(s.node || "").trim();
    const onC = String(s.country || "").trim();
    const cc = " (" + t("scan.filters.07") + ")";
    const parts = [];
    if (exN) parts.push("✗ " + exN);
    if (exC) parts.push("✗ " + exC + cc);
    if (onN) parts.push("✓ " + onN);
    if (onC) parts.push("✓ " + onC + cc);
    if (!parts.length) { el.hidden = true; el.textContent = ""; el.removeAttribute("title"); return; }
    el.hidden = false;
    el.textContent = parts.join(" · ");
    el.setAttribute("title", tF("scan.filters.08", { v: parts.join("; ") }));
  }

  function syncStateFromInputs() {
    const s = S.scan;
    s.tunPing = $("#fTunPing").checked;
    s.full = $("#fFull").checked;
    s.sample = +$("#fSample").value || 10;
    s.jt = +$("#fJt").value || 10;
    s.timeout = +$("#fTimeout").value || 2;
    s.tunPingCount = +$("#fTunPingCount").value || 10;
    s.exclNode = $("#fExclNode").value;
    s.exclCountry = $("#fExclCountry").value;
    s.node = $("#fNode").value;
    s.country = $("#fCountry").value;
    s.i1Sni = $("#fI1Sni").value;
    // v2.7.0 (объединение параметров): Jc/Jmin/Jmax на вкладке «Скан» — ТЕ ЖЕ
    // значения, что и в генераторе конфигов (S.cfg.obf — единый источник):
    // правка в любом месте синхронно обновляет другое и предпросмотр конфига
    const junkIn = {
      jc: $("#fJc").value === "" ? "" : +$("#fJc").value,
      jmin: $("#fJmin").value === "" ? "" : +$("#fJmin").value,
      jmax: $("#fJmax").value === "" ? "" : +$("#fJmax").value,
    };
    /* v2.8.2 (запрос пользователя): AWG 3.1 прямо на вкладке «Скан» — тумблер
       «Тайминги AWG 3.1» и тайминги — ТЕ ЖЕ общие значения, что и в конфиге
       (S.cfg.ver / S.cfg.obf — единый источник, как junk в v2.7.0): правка
       здесь синхронно меняет вкладку «Конфиг» и предпросмотр.
       ВАЖНО: все чтения формы — ДО любых записей-зеркал (syncCfgInputsFromState
       пишет зеркала обратно, в т.ч. fUse31): иначе одна половина sync могла бы
       перетереть вторую (война зеркал внутри одного вызова). */
    const u31 = document.getElementById("fUse31");
    const u31Val = u31 ? !!u31.checked : null;
    const t31 = {};
    const T31_IDS = { cpa: "fCpa", rekeyAfter: "fRekeyAfter", rekeyTo: "fRekeyTo", rejectAfter: "fRejectAfter", keepaliveTo: "fKeepaliveTo", maxHs: "fMaxHs" };
    Object.keys(T31_IDS).forEach((k) => {
      const el = document.getElementById(T31_IDS[k]);
      if (el) t31[k] = String(el.value == null ? "" : el.value).trim();
    });
    const trEl = document.getElementById("fTrailers");
    if (trEl) t31.trailers = trEl.checked ? "on" : "off";
    const ncEl = document.getElementById("fNoCookies");
    if (ncEl) t31.noCookies = ncEl.checked ? "on" : "off";
    let cfgTouched = false;
    // junk: правка на «Скан» → общий источник
    const oj = S.cfg.obf;
    if (junkIn.jc !== oj.jc || junkIn.jmin !== oj.jmin || junkIn.jmax !== oj.jmax) {
      oj.jc = junkIn.jc;
      oj.jmin = junkIn.jmin;
      oj.jmax = junkIn.jmax;
      cfgTouched = true;
    }
    // тумблер 3.1: awg31 ↔ awg20 (общий источник «Конфиг → Версия»)
    if (u31Val !== null) {
      if (u31Val && S.cfg.ver !== "awg31") { S.cfg.ver = "awg31"; cfgTouched = true; }
      else if (!u31Val && S.cfg.ver === "awg31") { S.cfg.ver = "awg20"; cfgTouched = true; }
    }
    // тайминги 3.1: правка на «Скан» → общий источник
    const o31 = S.cfg.obf;
    Object.keys(t31).forEach((k) => {
      if (o31[k] !== t31[k]) { o31[k] = t31[k]; cfgTouched = true; }
    });
    if (cfgTouched) {
      syncCfgInputsFromState();
      renderConf();
    }
    s.genJunk = $("#fGenJunk").checked;
    s.masqueSni = $("#fMasqueSni").value;
    s.masqueAttempts = +$("#fMasqueAttempts").value || 3;
    s.through = $("#fThrough").value;
    s.innerProto = $("#fInnerProto").value;
    s.target = $("#fTarget").value;
    s.pingTarget = $("#fPingTarget").value;
    s.port = $("#fPort").value;
    s.ipv6 = $("#fIpv6").checked;
    s.speed = $("#fSpeed").checked;
    s.bestBySpeed = $("#fBestBySpeed").checked;
    // v2.8.0 (F4): автоподбор I1 (guard: в тестовом окружении поля может не быть)
    const aI1 = document.getElementById("fAutoI1");
    if (aI1) s.autoI1 = aI1.checked;
    // v2.8.2 (вариант 1): «Свои флаги CLI» (guard — как у fAutoI1)
    const ea = document.getElementById("fExtraArgs");
    if (ea) s.extraArgs = String(ea.value == null ? "" : ea.value);
    if (IS_MOCK && window.NeutralinoMock) window.NeutralinoMock.autoI1Armed = !!s.autoI1; // демо-сценарий пустого скана
  }

  function syncInputsFromState() {
    const s = S.scan;
    $("#fTunPing").checked = s.tunPing;
    $("#fFull").checked = s.full;
    $("#fSample").value = s.sample;
    $("#fJt").value = s.jt;
    $("#fTimeout").value = s.timeout;
    $("#fTunPingCount").value = s.tunPingCount;
    $("#fExclNode").value = s.exclNode;
    $("#fExclCountry").value = s.exclCountry;
    $("#fNode").value = s.node;
    $("#fCountry").value = s.country;
    $("#fI1Sni").value = s.i1Sni;
    // v2.7.0: junk-поля скана показывают ОБЩИЕ значения S.cfg.obf (как на вкладке «Конфиг»)
    const oj2 = S.cfg.obf;
    $("#fJc").value = oj2.jc;
    $("#fJmin").value = oj2.jmin;
    $("#fJmax").value = oj2.jmax;
    $("#fGenJunk").checked = s.genJunk;
    $("#fMasqueSni").value = s.masqueSni;
    $("#fMasqueAttempts").value = s.masqueAttempts;
    $("#fThrough").value = s.through;
    $("#fInnerProto").value = s.innerProto;
    $("#fTarget").value = s.target;
    $("#fPingTarget").value = s.pingTarget;
    $("#fPort").value = s.port;
    $("#fIpv6").checked = s.ipv6;
    $("#fSpeed").checked = s.speed;
    $("#fBestBySpeed").checked = s.bestBySpeed;
    const aI1b = document.getElementById("fAutoI1");
    if (aI1b) aI1b.checked = !!s.autoI1; // v2.8.0 (F4)
    /* v2.8.2: AWG 3.1 на «Скан» — зеркала общего источника (тумблер = cfg.ver,
       тайминги = S.cfg.obf; как junk-поля выше) + «Свои флаги CLI» */
    const u31b = document.getElementById("fUse31");
    if (u31b) u31b.checked = S.cfg.ver === "awg31";
    const o31b = S.cfg.obf;
    const T31_IDS2 = { fCpa: "cpa", fRekeyAfter: "rekeyAfter", fRekeyTo: "rekeyTo", fRejectAfter: "rejectAfter", fKeepaliveTo: "keepaliveTo", fMaxHs: "maxHs" };
    Object.keys(T31_IDS2).forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.value = o31b[T31_IDS2[id]];
    });
    const trB = document.getElementById("fTrailers");
    if (trB) trB.checked = o31b.trailers === "on";
    const ncB = document.getElementById("fNoCookies");
    if (ncB) ncB.checked = o31b.noCookies === "on";
    const eaB = document.getElementById("fExtraArgs");
    if (eaB) eaB.value = s.extraArgs || "";
    $$("#protoSeg .seg__btn").forEach((b) => b.classList.toggle("is-active", b.getAttribute("data-proto") === s.proto));
    $$("#i1Seg .seg__btn").forEach((b) => b.classList.toggle("is-active", (b.getAttribute("data-i1") || "") === (s.genI1 || "")));
    $("#cardAwg").classList.toggle("hidden", s.proto !== "awg");
    $("#cardMasque").classList.toggle("hidden", !(s.proto === "masque" || s.proto === "masque-h2"));
  }

  function syncCfgFromInputs() {
    const c = S.cfg;
    const o = c.obf;
    c.dnsV6 = $("#cfgDnsV6").checked; // v2.4.3
    c.dnsCustom = $("#cfgDnsCustom").value;
    c.endpoint = $("#cfgEndpoint").value.trim();
    c.mtu = +$("#cfgMtu").value || 0;
    c.keepalive = +$("#cfgKeepalive").value || 0;
    c.allowed = $("#cfgAllowed").value;
    c.allowedCustom = $("#cfgAllowedCustom").value;
    c.tableOff = $("#cfgTableOff").checked;
    // v2.7.0: экспорт в сторонние клиенты — reserved/доп. ключи WireSock
    // (guard: в тестовом окружении без autoDom полей может не быть)
    const exRes = document.getElementById("cfgReserved");
    if (exRes) {
      c.reserved = exRes.value.replace(/[^0-9,]/g, "").replace(/,+$/, "").trim();
      c.wsId = $("#cfgWsId").value.trim();
      c.wsIp = $("#cfgWsIp").value.trim();
      c.wsIb = $("#cfgWsIb").value.trim();
    }
    o.jc = +$("#cfgJc").value || 0;
    o.jmin = +$("#cfgJmin").value || 0;
    o.jmax = +$("#cfgJmax").value || 0;
    o.s1 = +$("#cfgS1").value || 0;
    o.s2 = +$("#cfgS2").value || 0;
    o.s3 = +$("#cfgS3").value || 0;
    o.s4 = +$("#cfgS4").value || 0;
    o.h1 = $("#cfgH1").value.trim();
    o.h2 = $("#cfgH2").value.trim();
    o.h3 = $("#cfgH3").value.trim();
    o.h4 = $("#cfgH4").value.trim();
    o.i1 = $("#cfgI1").value.trim();
    o.cpa = $("#cfgCpa").value.trim();
    o.rekeyAfter = $("#cfgRekeyAfter").value.trim();
    o.rekeyTo = $("#cfgRekeyTo").value.trim();
    o.rejectAfter = $("#cfgRejectAfter").value.trim();
    o.keepaliveTo = $("#cfgKeepaliveTo").value.trim();
    o.maxHs = $("#cfgMaxHs").value.trim();
    o.trailers = $("#cfgTrailers").value;
    o.noCookies = $("#cfgNoCookies").value;
    o.hpk = $("#cfgHpk").value.trim();
  }

  function syncCfgInputsFromState() {
    const c = S.cfg;
    const o = c.obf;
    $("#cfgDnsCustom").value = c.dnsCustom;
    $("#cfgDnsV6").checked = c.dnsV6 !== false; // v2.4.3: у старых сохранённых состояний поля нет → включено
    $("#cfgEndpoint").value = c.endpoint;
    $("#cfgMtu").value = c.mtu;
    $("#cfgKeepalive").value = c.keepalive;
    $("#cfgAllowed").value = c.allowed;
    $("#cfgAllowedCustom").value = c.allowedCustom;
    $("#cfgTableOff").checked = c.tableOff;
    $("#cfgJc").value = o.jc; $("#cfgJmin").value = o.jmin; $("#cfgJmax").value = o.jmax;
    // v2.7.0: junk-поля карточки «Обфускация AmneziaWG» на вкладке «Скан» — те же
    // общие значения: правка на «Конфиге» мгновенно видна на «Скан»
    $("#fJc").value = o.jc; $("#fJmin").value = o.jmin; $("#fJmax").value = o.jmax;
    // v2.8.2: тумблер «Тайминги AWG 3.1» на «Скан» — зеркало cfg.ver: смена версии
    // на «Конфиге» (в т.ч. импорт .conf/бэкапа) мгновенно видна на «Скан», иначе
    // следующий ввод в форме скана вернул бы старое значение (война зеркал)
    const u31m = document.getElementById("fUse31");
    if (u31m) u31m.checked = c.ver === "awg31";
    $("#cfgS1").value = o.s1; $("#cfgS2").value = o.s2; $("#cfgS3").value = o.s3; $("#cfgS4").value = o.s4;
    $("#cfgH1").value = o.h1; $("#cfgH2").value = o.h2; $("#cfgH3").value = o.h3; $("#cfgH4").value = o.h4;
    $("#cfgI1").value = o.i1;
    $("#cfgCpa").value = o.cpa; $("#cfgRekeyAfter").value = o.rekeyAfter; $("#cfgRekeyTo").value = o.rekeyTo;
    $("#cfgRejectAfter").value = o.rejectAfter; $("#cfgKeepaliveTo").value = o.keepaliveTo; $("#cfgMaxHs").value = o.maxHs;
    $("#cfgTrailers").value = o.trailers; $("#cfgNoCookies").value = o.noCookies; $("#cfgHpk").value = o.hpk;
    $$("#cfgVerSeg .seg__btn").forEach((b) => b.classList.toggle("is-active", b.getAttribute("data-ver") === c.ver));
    $$("#cfgDnsSeg .seg__btn").forEach((b) => b.classList.toggle("is-active", b.getAttribute("data-dns") === c.dns));
    $("#cfgDnsCustom").classList.toggle("hidden", c.dns !== "custom");
    $("#cfgAllowedCustom").classList.toggle("hidden", c.allowed !== "custom");
    // v2.7.0: экспорт в сторонние клиенты
    if (document.getElementById("cfgReserved")) {
      $("#cfgReserved").value = c.reserved || "";
      $("#cfgWsId").value = c.wsId || "";
      $("#cfgWsIp").value = c.wsIp || "";
      $("#cfgWsIb").value = c.wsIb || "";
    }
  }

  function stateJson() {
    return JSON.stringify({ scan: S.scan, cfg: S.cfg, settings: S.settings, customPresets: S.customPresets, compact: S.compact, foundCmd: S.foundCmd || "", history: S.history.slice(0, 10), qcHistory: S.qcHistory.slice(0, 50) });
  }

  function writeStateNow() {
    if (!HAS_NL) return Promise.resolve();
    try {
      return store().setData("state", stateJson()).catch(() => {});
    } catch (e) { return Promise.resolve(); }
  }

  const persist = debounce(writeStateNow, 400);

  // v2.4.6 (F17): явный flush — запись БЕЗ дебаунса; после значимых операций
  // (смена папки данных, сброс) вызываем flushSave() и ДОЖИДАЕМСЯ записи
  async function flushSave() {
    await writeStateNow();
  }

  window.addEventListener("beforeunload", () => {
    writeStateNow();
  });

  /* ───────── проверка warpscout ───────── */
  // v2.2.0: проверка версии через spawnProcess вместо не-stream execCommand.
  // Причина: нативные вызовы Neutralino обрабатываются ПО ОЧЕРЕДИ (websocket-хендлер
  // синхронный) — execCommand «warpscout version» при медленном антивирусе держал
  // очередь десятки секунд, и ВСЕ кнопки (включая «Открыть папку») отвечали с
  // задержкой до ~30 с. spawnProcess возвращается сразу, вывод приходит событиями,
  // зависший процесс убивается по таймауту 8 с. Плюс кэш результата на 60 с.
  async function checkWarpscout(force) {
    const el = $("#stWs");
    if (!force && S.wsChecked && S.wsVersionOk && Date.now() - (S.wsCheckedAt || 0) < 60000) return true;
    if (S.wsChecking) {
      // v2.4.2 FIX: force-проверка во время идущей — дожидаемся ЕЁ результата,
      // а не возвращаем устаревший false (ложное «не найден» при живом exe)
      if (force && S.wsInflight) return S.wsInflight;
      return S.wsChecked ? S.wsVersionOk : false;
    }
    S.wsChecking = true;
    S.wsInflight = checkWarpscoutRun(el);
    try {
      return await S.wsInflight;
    } finally {
      S.wsChecking = false;
      S.wsInflight = null;
    }
  }

  async function checkWarpscoutRun(el) {
    let ok = false;
    let fileThere = false;
    try {
      // v2.4.0: сперва ЧЕСТНО резолвим путь. Пользователь может указать сам exe, папку
      // с exe или папку приложения (exe внутри bin). Битый/устаревший путь из настроек
      // больше не блокирует штатные места — см. resolveWarpscoutPath().
      const res = await resolveWarpscoutPath();
      S.paths.wsTried = res.tried;
      S.paths.wsCheckedList = res.checked;
      S.paths.wsFound = res.found;
      // v2.4.1: папка bin на месте, а warpscout.exe в ней нет? — почти наверняка
      // антивирус удалил файл при распаковке ZIP (или архив распакован не целиком)
      S.paths.appBinMissing = false;
      if (!res.found && S.paths.appDir) {
        S.paths.appBinMissing = await dirThere(S.paths.appDir + "\\bin");
      }
      if (res.found) {
        S.paths.wsPath = res.path;
        fileThere = true;
        const inp = $("#setWsPath");
        if (inp && inp.value.trim() !== res.path) inp.value = res.path;
        // v2.6.9: нормализация ТОЛЬКО явно заданного custom. Найденный штатный
        // путь больше не записывается в настройки сам по себе: на Android он
        // лежит в /data/app/~~<random>/… и МЕНЯЕТСЯ при каждом обновлении APK —
        // автосохранённая копия протухала, и computePaths при каждом запуске
        // писал data.22, а «очистить поле» в настройках было нечем (регресс
        // отчёта 2026-10-25). Пустой custom остаётся пустым — путь резолвится
        // динамически при каждом запуске.
        const cur = String(S.settings.wsPath || "").trim();
        if (cur && cur.toLowerCase() !== res.path.toLowerCase()) {
          S.settings.wsPath = res.path; // нормализация: в настройках храним точный путь к exe
          persist();
        }
      }
      if (IS_MOCK) {
        S.wsVersion = "0.19.0"; // v2.9.1: демонстрационное ядро комплекта
        ok = true;
      } else if (fileThere) {
        let proc = null;
        let exitCode = null; // v2.4.6 (F37)
        let killedByTimeout = false; // v2.6.3: процесс убили МЫ по таймауту (killProc exit-событие не синтезирует)
        try { proc = await os().spawnProcess(quoteExe() + " version"); } catch (e) { proc = null; }
        const out = await new Promise((resolve) => {
          let buf = "";
          let done = false;
          const finish = () => { if (!done) { done = true; resolve(buf.trim()); } };
          if (proc && proc.id != null) {
            registerProc(proc.id, (d) => {
              if (d.type === "stdout" || d.type === "stderr") buf += typeof d.data === "string" ? d.data : "";
              else if (d.type === "exit") { exitCode = exitCodeOf(d.data); unregisterProc(proc.id); finish(); }
            });
            // v2.6.3 (фикс регресса FE-3): таймаут 12 с — БОЛЬШЕ двухтактного свипа
            // моста (2 × 5 с, 04-bridge). Раньше было 8 с: при потере exit-события
            // синтетический exit (-1) приходил ПОЗЖЕ нашего таймаута, exitCode
            // оставался null, и гейт F37 ниже отвергал ВАЛИДНУЮ версию из stdout —
            // пользователь получал «warpscout: не найден» / «версию получить
            // не удалось» при живом exe (регресс 2.6.2 против 2.6.1, где свип
            // был однотактным и успевал за 8 с).
            setTimeout(async () => {
              killedByTimeout = true;
              await killProc(proc.id);
              unregisterProc(proc.id);
              finish();
            }, 12000);
          } else finish();
        });
        // v2.4.6 (F37): версия принимается только при чистом завершении процесса.
        // 143/-1 прощаем (наш таймаут/синтетика свипа); v2.6.3: exitCode == null
        // прощаем ТОЛЬКО когда процесс убили мы сами по таймауту (killedByTimeout:
        // killProc не синтезирует exit-событие, но stdout-ответ warpscout уже в buf).
        // Настоящий ненулевой код (антивирус-обёртка и т.п.) по-прежнему отвергается.
        if (/^\d+\.\d+/.test(out) && (exitCode === 0 || exitCode === 143 || exitCode === -1 || (exitCode == null && killedByTimeout))) {
          S.wsVersion = out;
          ok = true;
        } else {
          S.wsVersion = "";
        }
      } else {
        S.wsVersion = "";
      }
    } catch (e) { /* помечаем «не отвечает» ниже */ }
    S.wsChecked = true;
    S.wsVersionOk = ok;
    S.wsCheckedAt = Date.now();
    S.wsFileThere = fileThere;
    renderStatusWs();
    renderWsHints(); // v2.4.0: подсказка обновляется ВСЕГДА — раньше при неудаче висело «Проверка не выполнялась»
    updateWsFullPath(); // v2.4.1: строка «Полный путь» синхронна с результатом
    checkWsUpdate().catch(() => {}); // v2.7.3: подсказка о новой версии warpscout (fire-and-forget, молчалива)
    if (el) {
      el.className = ok ? "statusline__row is-ok" : "statusline__row is-err";
      el.title = S.paths.wsPath;
    }
    return ok;
  }

  /* ───────── v2.7.3: подсказка о новой версии warpscout (issue #1, предложение 2) ─────────
     Ядро warpscout входит в комплект WarpScoutGUI, поэтому «обновить warpscout» для
     пользователя = обновить приложение. Один раз за сессию (и не чаще раза в 12 ч —
     метка в localStorage) приложение читает последний релиз vernette/warpscout через
     GitHub API (CSP: connect-src https://api.github.com — единственный внешний хост,
     запрос read-only HTTPS без данных пользователя) и при более свежей версии
     показывает строку ⬆ в статус-линии сайдбара; клик — последний релиз warpscout
     у vernette (v2.9.1: раньше вёл на релизы GUI, что путало — строка говорит
     именно про ядро; релизы GUI ведёт отдельная строка ⬆ WarpScoutGUI).
     Любая ошибка (нет сети, лимит API, таймаут) — молча: подсказка не критична
     для работы. */
  const WS_UPD_URL = "https://api.github.com/repos/vernette/warpscout/releases/latest";
  const WS_UPD_TTL = 12 * 60 * 60 * 1000; // повтор не чаще раза в 12 ч

  function wsParseTag(tag) {
    // релизы vernette: «v0.17.0»/«v0.17»; мусор и пустота → "" (подсказка не показывается)
    const m = String(tag == null ? "" : tag).trim().match(/^v?(\d+\.\d+(?:\.\d+)?)/);
    return m ? m[1] : "";
  }
  function wsUpdFor(cur, latestTag) {
    // версия комплекта + тег релиза → версия для подсказки ("0.17.1") или "" (тишина)
    const lat = wsParseTag(latestTag);
    const a = wsVersionParts(cur);
    const b = wsVersionParts(lat);
    if (!a || !b) return "";
    for (let i = 0; i < 3; i++) {
      if (a[i] !== b[i]) return b[i] > a[i] ? lat : "";
    }
    return ""; // тот же релиз — тишина
  }
  function renderWsUpd() {
    const el = $("#stWsUpd");
    if (!el) return;
    if (S.wsUpdLatest && S.wsUpdCur === S.wsVersion) {
      el.hidden = false;
      el.textContent = tF("upd.01", { v: S.wsUpdLatest });
      el.title = tF("upd.02", { v: S.wsUpdLatest, cur: S.wsUpdCur });
      el.className = "statusline__row is-upd";
      el.setAttribute("role", "button");
      el.setAttribute("tabindex", "0");
    } else {
      el.hidden = true;
      el.textContent = "";
      el.className = "statusline__row";
      el.removeAttribute("title");
      el.removeAttribute("role");
      el.removeAttribute("tabindex");
    }
  }
  function openWsUpd() {
    // v2.9.1: клик ведёт на последний релиз warpscout (vernette), а не на релизы GUI —
    // строка говорит именно про ядро; у GUI своя строка ⬆ и свой адрес (openGuiUpd)
    const url = "https://github.com/vernette/warpscout/releases/latest";
    if (IS_MOCK) { window.open(url, "_blank", "noopener"); return; }
    try { Promise.resolve(os().open(url)).catch(() => {}); } catch (e) {}
  }
  async function checkWsUpdate() {
    if (!S.wsVersion) return; // версия комплекта неизвестна — нечему подсказывать
    if (S.wsUpdLatest && S.wsUpdCur === S.wsVersion) { renderWsUpd(); return; }
    let cached = null;
    try { cached = JSON.parse(localStorage.getItem("wsg.wsUpd.v1") || "null"); } catch (e) { cached = null; }
    if (cached && cached.latest && Date.now() - (cached.ts || 0) < WS_UPD_TTL) {
      S.wsUpdCur = S.wsVersion;
      S.wsUpdLatest = wsUpdFor(S.wsVersion, cached.latest);
      renderWsUpd();
      return;
    }
    if (IS_MOCK) { // демо: показываем вид подсказки на заведомо свежем «релизе» (данные условные)
      S.wsUpdCur = S.wsVersion;
      S.wsUpdLatest = wsUpdFor(S.wsVersion, "v0.18.1");
      renderWsUpd();
      return;
    }
    try {
      const ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
      const tm = ctl ? setTimeout(() => ctl.abort(), 10000) : null;
      const res = await fetch(WS_UPD_URL, { headers: { "Accept": "application/vnd.github+json" }, signal: ctl ? ctl.signal : undefined });
      if (tm) clearTimeout(tm);
      if (!res.ok) return; // сеть/лимит API — молча, повторим при следующем запуске
      const j = await res.json();
      if (!j || !j.tag_name) return;
      S.wsUpdCur = S.wsVersion;
      S.wsUpdLatest = wsUpdFor(S.wsVersion, j.tag_name);
      try { localStorage.setItem("wsg.wsUpd.v1", JSON.stringify({ ts: Date.now(), latest: String(j.tag_name) })); } catch (e) {}
      renderWsUpd();
    } catch (e) { /* нет сети / таймаут / лимит — молча */ }
  }

  /* ───────── v2.8.0: подсказка о новой версии самого WarpScoutGUI (F2) ─────────
     Симметрично подсказке warpscout (v2.7.3): раз за сессию (и не чаще раза в
     12 ч — своя метка в localStorage) читаем последний релиз СВОЕГО репозитория
     (RVMXL/WarpScoutGUI-AWG через releases/latest — пререлизы и черновики GitHub
     в этот эндпоинт не отдаёт, значит банер появляется только когда версия
     переведена в полноценный релиз) и при более свежей версии показываем строку
     ⬆ в статус-линии. Тот же внешний хост api.github.com из CSP, read-only,
     без данных пользователя; любая ошибка — молча. */
  const GUI_UPD_URL = "https://api.github.com/repos/RVMXL/WarpScoutGUI-AWG/releases/latest";
  const GUI_UPD_TTL = 12 * 60 * 60 * 1000; // повтор не чаще раза в 12 ч

  function guiAppVersion() {
    // единый источник версии GUI — neutralino.config.json через NL_APPVERSION
    return String(window.NL_APPVERSION || "").trim();
  }
  function guiParseTag(tag) {
    // теги этого репо: «v2.8.0»; мусор/пустота → "" (банер не показывается)
    const m = String(tag == null ? "" : tag).trim().match(/^v?(\d+\.\d+(?:\.\d+)?)/);
    return m ? m[1] : "";
  }
  function guiUpdFor(cur, latestTag) {
    const lat = guiParseTag(latestTag);
    const a = wsVersionParts(cur);
    const b = wsVersionParts(lat);
    if (!a || !b) return "";
    for (let i = 0; i < 3; i++) {
      if (a[i] !== b[i]) return b[i] > a[i] ? lat : "";
    }
    return ""; // та же версия — тишина
  }
  function renderGuiUpd() {
    const el = $("#stGuiUpd");
    if (!el) return;
    if (S.guiUpdLatest && S.guiUpdCur === guiAppVersion()) {
      el.hidden = false;
      el.textContent = tF("upd.03", { v: S.guiUpdLatest });
      el.title = tF("upd.04", { v: S.guiUpdLatest, cur: S.guiUpdCur });
      el.className = "statusline__row is-upd";
      el.setAttribute("role", "button");
      el.setAttribute("tabindex", "0");
    } else {
      el.hidden = true;
      el.textContent = "";
      el.className = "statusline__row";
      el.removeAttribute("title");
      el.removeAttribute("role");
      el.removeAttribute("tabindex");
    }
  }
  function openGuiUpd() {
    const url = "https://github.com/RVMXL/WarpScoutGUI-AWG/releases";
    if (IS_MOCK) { window.open(url, "_blank", "noopener"); return; }
    try { Promise.resolve(os().open(url)).catch(() => {}); } catch (e) {}
  }
  async function checkGuiUpdate() {
    const cur = guiAppVersion();
    if (!cur) return; // версия GUI неизвестна — нечему подсказывать
    if (S.guiUpdLatest && S.guiUpdCur === cur) { renderGuiUpd(); return; }
    let cached = null;
    try { cached = JSON.parse(localStorage.getItem("wsg.guiUpd.v1") || "null"); } catch (e) { cached = null; }
    if (cached && cached.latest && Date.now() - (cached.ts || 0) < GUI_UPD_TTL) {
      S.guiUpdCur = cur;
      S.guiUpdLatest = guiUpdFor(cur, cached.latest);
      renderGuiUpd();
      return;
    }
    if (IS_MOCK) { // демо: вид банера на заведомо свежей «версии» (данные условные)
      S.guiUpdCur = cur;
      S.guiUpdLatest = guiUpdFor(cur, "v2.9.0");
      renderGuiUpd();
      return;
    }
    try {
      const ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
      const tm = ctl ? setTimeout(() => ctl.abort(), 10000) : null;
      const res = await fetch(GUI_UPD_URL, { headers: { "Accept": "application/vnd.github+json" }, signal: ctl ? ctl.signal : undefined });
      if (tm) clearTimeout(tm);
      if (!res.ok) return; // сеть/лимит API — молча, повторим при следующем запуске
      const j = await res.json();
      if (!j || !j.tag_name) return;
      S.guiUpdCur = cur;
      S.guiUpdLatest = guiUpdFor(cur, j.tag_name);
      try { localStorage.setItem("wsg.guiUpd.v1", JSON.stringify({ ts: Date.now(), latest: String(j.tag_name) })); } catch (e) {}
      renderGuiUpd();
    } catch (e) { /* нет сети / таймаут / лимит — молча */ }
  }

  async function browseWsPath() {
    let p;
    try {
      p = await os().showOpenDialog(t("misc.23"), { multiSelections: false, filters: [{ name: "warpscout.exe", extensions: ["exe"] }] });
    } catch (e) { p = null; }
    let picked = null;
    if (Array.isArray(p) && p[0]) picked = p[0];
    else if (typeof p === "string" && p) picked = p;
    if (IS_MOCK && !picked) { toast(t("misc.22"), "err"); return; }
    if (!picked) return;
    S.settings.wsPath = picked;
    S.paths.wsPath = picked;
    $("#setWsPath").value = picked;
    updateWsFullPath();
    persist();
    checkWarpscout(true); // v2.4.0: force — пользователь явно попросил проверку
  }

  /* ───────── инициализация ───────── */
  // v2.2.0: имя нашего exe (имя веб-кэш-папки рантайм берёт ИЗ ИМЕНИ БИНАРНИКА,
  // с расширением — см. lib/webview/webview.h: userDataFolder = %APPDATA% + PathFindFileNameW(exe))
  function exeFileName() {
    const a0 = window.NL_ARGS && window.NL_ARGS[0] ? String(window.NL_ARGS[0]) : "";
    const m = a0.match(/([^\\/"']+)\.exe\s*$/i);
    if (m) return m[1] + ".exe";
    // v2.5.0: вне Windows бинарник без .exe — берём имя файла из пути запуска
    if (!IS_WIN) {
      const i = Math.max(a0.lastIndexOf("\\"), a0.lastIndexOf("/"));
      const nm = (i >= 0 ? a0.slice(i + 1) : a0).trim();
      if (nm) return nm;
      return GUI_EXE;
    }
    return "WARPScoutGUI.exe";
  }

  // v2.3.0: папка приложения — по полному пути из NL_ARGS[0], а НЕ по window.NL_PATH.
  // NL_PATH после перезапуска внешним скриптом (Start-Process из чужого рабочего
  // каталога) может оказаться неверным — тогда приложение «не находит warpscout в
  // своей папке». NL_ARGS[0] — фактический путь запущенного exe, от CWD не зависит.
  function exeDirName() {
    const a0 = window.NL_ARGS && window.NL_ARGS[0] ? String(window.NL_ARGS[0]) : "";
    const i = Math.max(a0.lastIndexOf("\\"), a0.lastIndexOf("/"));
    if (i > 0) {
      const dir = a0.slice(0, i).replace(/[\\/]+$/, "");
      // v2.5.0: абсолютные пути — буква диска / UNC (Windows) или корень "/" (POSIX)
      if (/^[a-zA-Z]:[\\/]/.test(dir) || dir.startsWith("\\\\") || dir.startsWith("/")) return dir;
    }
    return window.NL_PATH ? String(window.NL_PATH).replace(/[\\/]+$/, "") : "";
  }

  // ─── v2.4.0: честный поиск warpscout.exe ───
  // Регресс v2.3.0: пользователь указывал в настройках ПАПКУ (например,
  // D:\Downloads\WARPScoutGUI), она сохранялась как есть и навсегда перекрывала
  // штатное место bin\ рядом с приложением; проверка пыталась «запустить папку»,
  // падала молча, а подсказка оставалась «Проверка не выполнялась». Теперь:
  // (1) папка — валидный ввод: ищем exe внутри (в корне и в bin\);
  // (2) битый custom больше не затирает штатные места — проверяем все кандидаты;
  // (3) существование проверяем fs.getStats (isFile), а не попыткой запуска.
  async function wsFileExists(p) {
    if (!p) return false;
    if (IS_MOCK) return /warpscout(\.exe|\.so)?$/i.test(String(p).replace(/[\\/]+$/, ""));
    try {
      const st = await fs().getStats(p);
      if (!st) return false;
      if (st.isFile === true || st.isDirectory === false) return String(st.type || "FILE").toUpperCase() !== "DIRECTORY";
      return false;
    } catch (e) { return false; }
  }

  function wsCandidates() {
    const list = [];
    const push = (p) => { if (p) list.push(String(p).replace(/[\\/]+$/, "")); };
    const custom = String(S.settings.wsPath || "").trim().replace(/[\\/]+$/, "");
    if (custom) {
      push(custom);                          // указан сам exe
      push(pxJoin(custom, WS_EXE));          // указана папка, где exe лежит рядом (v2.5.0)
      push(pxJoin(pxJoin(custom, "bin"), WS_EXE)); // указана папка приложения (exe внутри bin)
    }
    // v2.5.0: Android — warpscout упакован как libwarpscout.so в nativeLibraryDir;
    // путь к нему приносит оболочка (window.NL_WS_PATH) — до пользовательских настроек
    if (IS_ANDROID && window.NL_WS_PATH) push(String(window.NL_WS_PATH));
    const appDir = String(S.paths.appDir || "").replace(/[\\/]+$/, "");
    if (appDir) {
      push(pxJoin(pxJoin(appDir, "bin"), WS_EXE)); // штатное место: bin рядом с WARPScoutGUI (v2.5.0)
      push(pxJoin(appDir, WS_EXE));          // warpscout лежит рядом с GUI
    }
    const nlPath = window.NL_PATH ? String(window.NL_PATH).replace(/[\\/]+$/, "") : "";
    if (nlPath && nlPath.toLowerCase() !== appDir.toLowerCase()) {
      push(pxJoin(pxJoin(nlPath, "bin"), WS_EXE));
      push(pxJoin(nlPath, WS_EXE));
    }
    const seen = new Set();
    return list.filter((p) => {
      const k = p.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }

  // v2.4.1: возвращаем ещё и checked — построчные результаты «есть/нет» для каждого
  // кандидата: они идут в подсказку и в «Скопировать диагностику», чтобы пользователь
  // ВИДЕЛ, где программа искала файл и что там нашлось (без скриншотов и догадок).
  async function resolveWarpscoutPath() {
    const cands = wsCandidates();
    const checked = [];
    for (const c of cands) {
      const ex = await wsFileExists(c);
      checked.push({ path: c, exists: !!ex });
      if (ex) return { path: c, found: true, tried: cands, checked };
    }
    return { path: "", found: false, tried: cands, checked };
  }

  // v2.4.1: существует ли КАТАЛОГ (для сценария «bin есть, а warpscout.exe в нём удалён антивирусом»)
  async function dirThere(p) {
    if (!p || IS_MOCK) return false;
    try {
      const st = await fs().getStats(p);
      // v2.4.2 FIX: у Neutralino 6.10 Stats НЕТ поля type ({size,isFile,isDirectory,createdAt,modifiedAt}) —
      // проверка st.type==="DIRECTORY" всегда давала false: appBinMissing не определялся,
      // а «📁 Показать в папке» писала «Папки нет на диске» для существующих папок.
      return !!st && st.isDirectory === true;
    } catch (e) { return false; }
  }

  // v2.4.1: полный путь — отдельной строкой под полем (жалоба пользователя: полный путь
  // «не был виден из-за короткой строки»). Дублируем в title поля — виден при наведении.
  function updateWsFullPath() {
    const code = $("#setWsFull");
    const inp = $("#setWsPath");
    if (!code && !inp) return;
    const inpVal = inp ? inp.value.trim() : "";
    // v2.4.2 FIX: пока пользователь печатает свой путь — показываем ЕГО ввод,
    // найденный путь показываем только когда он совпадает с полем
    const shown = (S.paths.wsFound && S.paths.wsPath && inpVal.toLowerCase() === S.paths.wsPath.toLowerCase()) ? S.paths.wsPath
      : (inpVal || S.paths.wsPath || "—");
    if (code) code.textContent = shown;
    if (inp) inp.title = shown;
  }

  async function computePaths() {
    let base = "";
    if (IS_MOCK) {
      // v2.5.0 (аудит A4): android-превью — base по-настоящему андроидный
      base = IS_ANDROID ? "/storage/emulated/0/Android/data/ru.warpscout.gui/files" : "C:\\Users\\Demo\\AppData\\Roaming";
    } else {
      let dataDir = "";
      try { dataDir = await os().getPath("data"); } catch (e) { dataDir = ""; }
      base = (dataDir || (window.NL_PATH || "") || "").replace(/[\\/]+$/, "");
      if (!base) base = "."; // крайний случай: относительно CWD
    }
    // v2.5.0 (аудит A6): android-превью показывает имя без .exe (как в реальной сборке)
    S.paths.exeName = IS_MOCK ? (IS_ANDROID ? "WARPScoutGUI" : "WARPScoutGUI.exe") : exeFileName();
    S.paths.udfPath = pxJoin(base, S.paths.exeName); // каталог веб-кэша (жёстко задан рантаймом) (v2.5.0)
    // v2.3.0 — НАОБОРОТ (просьба пользователя): данные (аккаунт + отчёты) живут ВНУТРИ
    // папки «<имя exe>», рядом с EBWebView. Эта папка создаётся рантаймом всегда и
    // существует с первого запуска — «одна папка» достигается без junction/PowerShell.
    S.paths.dataDirDefault = S.paths.udfPath;
    S.paths.legacyDataDir = pxJoin(base, "WARPScoutGUI"); // v2.1–2.2: старая папка (для автопереноса) (v2.5.0)
    // v2.2.0: пользовательская папка данных (Настройки → «Папка данных»)
    let root = (S.settings.dataRoot || "").trim();
    // v2.3.0: нормализация — старое умолчание и сама папка exe больше не считаются «своей папкой»
    if (root) {
      const rl = root.toLowerCase();
      if (rl === (S.paths.legacyDataDir || "").toLowerCase() || rl === S.paths.udfPath.toLowerCase()) {
        S.settings.dataRoot = "";
        root = "";
      }
    }
    if (root && !IS_MOCK) {
      let ok = true;
      try { await ensureDir(root); } catch (e) { ok = false; }
      if (ok) { try { await fs().readDirectory(root); } catch (e) { ok = false; } }
      if (!ok) {
        S.settings.dataRoot = "";
        root = "";
        toast(t("data.12"), "err");
      }
    }
    S.paths.dataDir = root || S.paths.dataDirDefault;
    S.paths.accPath = pxJoin(S.paths.dataDir, "warpscout-account.json"); // v2.5.0
    S.paths.reportsDir = pxJoin(S.paths.dataDir, "reports"); // v2.5.0
    // v2.4.0: warpscout ищем по всем типичным местам: пользовательский путь (сам exe,
    // папка с exe или папка приложения с bin\), затем bin/папка приложения, затем NL_PATH.
    // Порядок и самозамазка — в wsCandidates()/resolveWarpscoutPath().
    S.paths.appDir = IS_MOCK ? String(window.NL_PATH || "") : exeDirName();
    const wsCustom = String(S.settings.wsPath || "").trim();
    S.paths.wsPath = "";
    S.paths.wsFound = false;
    S.paths.wsTried = [];
    const wsRes = await resolveWarpscoutPath();
    S.paths.wsTried = wsRes.tried;
    S.paths.wsCheckedList = wsRes.checked;
    S.paths.wsFound = wsRes.found;
    if (wsRes.found) {
      S.paths.wsPath = wsRes.path;
      // v2.6.2 (FE-21) → v2.6.9: custom хранится, только пока он ЖИВОЙ.
      // Живой = найденный бинарь произошёл от custom (custom — префикс найденного
      // пути: сам exe или папка, из которой достали exe). Легитимные сценарии
      // («сознательно держу другую версию CLI», custom-папка) не ломаются и
      // не тостят. А вот если найденный путь НЕ произошёл от custom — custom-файла
      // на диске больше нет (типовой случай: обновление Android-приложения сменило
      // /data/app/~~<random>/…, но и переезд/удаление папки на десктопе). Такая
      // настройка бесполезна (wsCandidates и так проверяет ВСЕХ кандидатов по
      // порядку) и невидима в UI (поле показывает найденный путь) — оставленная
      // она превращалась в ВЕЧНЫЙ тост data.22 при каждом запуске. Поэтому
      // очищаем её ЯВНО, но не молча: одноразовый тост с найденным путём.
      const cl = wsCustom.replace(/[\\/]+$/, "").toLowerCase();
      const pl = wsRes.path.toLowerCase();
      const customAlive = !wsCustom || pl === cl || pl.startsWith(cl + "\\") || pl.startsWith(cl + "/");
      if (wsCustom && !customAlive) {
        S.settings.wsPath = "";
        persist();
        toast(tF("data.22", { p: wsRes.path }), "warn");
      }
    }
    if (!S.paths.wsPath) {
      S.paths.wsPath = wsCustom || (S.paths.appDir ? pxJoin(pxJoin(S.paths.appDir, "bin"), WS_EXE) : (window.NL_PATH ? pxJoin(pxJoin(window.NL_PATH, "bin"), WS_EXE) : pxJoin("bin", WS_EXE))); // v2.5.0
    }
    S.paths.wsCustom = String(S.settings.wsPath || "").trim(); // v2.6.9: после возможной самоочистки мёртвого custom
    // v2.1.0: папка данных существует с первого запуска — иначе warpscout не сможет
    // сохранить аккаунт (не создаёт родительские каталоги), а «Открыть папку» падал
    await ensureDir(S.paths.dataDir);
    await ensureDir(S.paths.reportsDir);
    $("#setWsPath").value = S.paths.wsFound ? S.paths.wsPath : (wsCustom || S.paths.wsPath);
    updateWsFullPath(); // v2.4.1: полный путь виден целиком сразу после расчёта путей
    $("#setAccPath").value = S.paths.accPath;
    $("#setReportDir").value = S.paths.reportsDir;
    const dr = $("#setDataRoot");
    if (dr) dr.value = S.paths.dataDir;
    // v2.2.0: полный путь — в подсказке каждой кнопки-папки: путаницы «какая из двух» больше нет
    [["#btnOpenAccFolder", S.paths.dataDir], ["#btnOpenAcc", S.paths.dataDir], ["#btnOpenReports", S.paths.reportsDir], ["#btnDataRootOpen", S.paths.dataDir]]
      .forEach(([sel, p]) => { const b = $(sel); if (b) b.title = p; });
  }

