/* ═══════════════════════════════════════════════════════════════
   v2.9.1: гард сети (16-net-guard) — чистые функции.
   Новые дефолты (ya.ru / mail.ru по TCP 443 + резолверы по TCP 53):
   из зоны «белых списков» ТСПУ резолверы по 443 молчали, и гард давал
   «ничего не ответило» даже на живом интернете. Плюс миграция старого
   дефолта v2.8.5, цепочка nc → /dev/tcp в POSIX-скрипте, разбор отчёта.
   И Docs-проверки анализатора AWG (19/20, docs.amnezia.org):
   HP-ключ 32 байта, S1–S4 ≥ 12 при HP, пересечение H1–H4 запрещено,
   defaultH + HP — штатная схема 3.1, RandomTrailers при неравных Sx.
   Ноль внешних зависимостей: node:test + node:assert.
   ═══════════════════════════════════════════════════════════════ */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { loadApp } = require("./helpers/loadApp.js");

const KEY = "A".repeat(43) + "="; // валидный 32-байтный base64 (AWG_B64_KEY_RE)
const NG_NEW_DEFAULTS = "ya.ru:443,mail.ru:443,77.88.8.8:53,223.5.5.5:53";
const NG_OLD_DEFAULTS = "77.88.8.8:443,77.88.8.88:443,77.88.8.7:443,223.5.5.5:443";

/* ── цели гарда: домены принимаются, мусор отбрасывается ── */

test("v2.9.1: netGuardParseTargets — новые дефолты с доменами", () => {
  const { wsgui } = loadApp({ nlOs: "Linux" });
  const list = wsgui.netGuardParseTargets("ya.ru:443, mail.ru:443;77.88.8.8:53  223.5.5.5:53");
  assert.strictEqual(list.length, 4);
  assert.deepStrictEqual([...list.map((x) => x.text)], ["ya.ru:443", "mail.ru:443", "77.88.8.8:53", "223.5.5.5:53"]);
  assert.strictEqual(list[0].host, "ya.ru", "hostname как цель поддерживается");
  assert.strictEqual(list[0].port, 443);
});

test("v2.9.1: netGuardParseTargets — дубли и мусор", () => {
  const { wsgui } = loadApp({ nlOs: "Linux" });
  const list = wsgui.netGuardParseTargets("ya.ru:443, ya.ru:443, мусор, :443, ya.ru:443");
  assert.strictEqual(list.length, 1);
  assert.strictEqual(list[0].text, "ya.ru:443");
});

/* ── миграция старого дефолта v2.8.5 ── */

test("v2.9.1: netGuardMaybeMigrateTargets — старый дефолт → новый", () => {
  const { wsgui } = loadApp({ nlOs: "Linux" });
  const m = wsgui.netGuardMaybeMigrateTargets;
  assert.strictEqual(m(NG_OLD_DEFAULTS), NG_NEW_DEFAULTS, "сырой старый дефолт");
  assert.strictEqual(m("77.88.8.8:443, 77.88.8.88:443;77.88.8.7:443,  223.5.5.5:443"),
    NG_NEW_DEFAULTS, "нормализованный старый дефолт (пробелы/разделители)");
});

test("v2.9.1: netGuardMaybeMigrateTargets — кастом не трогаем", () => {
  const { wsgui } = loadApp({ nlOs: "Linux" });
  const m = wsgui.netGuardMaybeMigrateTargets;
  assert.strictEqual(m("1.2.3.4:443,ya.ru:443"), "1.2.3.4:443,ya.ru:443");
  assert.strictEqual(m("ya.ru:443"), "ya.ru:443");
  assert.strictEqual(m(""), "", "пустое — пустое");
  assert.strictEqual(m(null), "");
  assert.strictEqual(m(undefined), "");
});

/* ── сборка команды чека ── */

test("v2.9.1: netGuardBuildCmd POSIX — nc и /dev/tcp цепочкой", () => {
  const { wsgui } = loadApp({ nlOs: "Linux" });
  const cmd = wsgui.netGuardBuildCmd([
    { text: "ya.ru:443", host: "ya.ru", port: 443 },
    { text: "77.88.8.8:53", host: "77.88.8.8", port: 53 },
  ]);
  assert.ok(cmd.startsWith("bash -c "), "POSIX: обёртка bash -c");
  assert.ok(cmd.includes("nc -z -w 3"), "первый способ — nc -z -w 3");
  assert.ok(cmd.includes("/dev/tcp/$h/$p"), "fallback — bash /dev/tcp");
  assert.ok(cmd.indexOf("nc -z -w 3") < cmd.indexOf("/dev/tcp/$h/$p"), "nc раньше /dev/tcp (цепочка, не elif)");
  assert.ok(cmd.includes("[ \"$ok\" = 0 ] && command -v timeout"), "fallback гейтится на ok=0");
  assert.ok(cmd.includes("ya.ru:443"), "цель-домен присутствует");
});

test("v2.9.1: netGuardBuildCmd Windows — powershell EncodedCommand", () => {
  const { wsgui } = loadApp({ nlOs: "Windows" });
  const cmd = wsgui.netGuardBuildCmd([{ text: "ya.ru:443", host: "ya.ru", port: 443 }]);
  assert.ok(cmd.startsWith("powershell -NoProfile -NonInteractive -EncodedCommand "));
});

/* ── разбор отчёта чекера ── */

test("v2.9.1: netGuardParseOutput — ok/fail, отсутствие цели = fail", () => {
  const { wsgui } = loadApp({ nlOs: "Linux" });
  const targets = [
    { text: "ya.ru:443", host: "ya.ru", port: 443 },
    { text: "77.88.8.8:53", host: "77.88.8.8", port: 53 },
    { text: "mail.ru:443", host: "mail.ru", port: 443 },
  ];
  const r = wsgui.netGuardParseOutput("ya.ru:443\tok\n77.88.8.8:53 fail\n", targets);
  assert.strictEqual(r.m, 3);
  assert.strictEqual(r.ok, 1);
  assert.deepStrictEqual([...r.rows.map((x) => x.up)], [true, false, false], "молчавшая цель = fail");
});

/* ── Docs: интервалы H ── */

test("v2.9.1: awgHInterval — диапазон/число/мусор", () => {
  const { wsgui } = loadApp({ nlOs: "Linux" });
  const P = wsgui.awgParseHValue, I = wsgui.awgHInterval;
  assert.deepStrictEqual([...I(P("5-60000"))], [5, 60000]);
  assert.deepStrictEqual([...I(P("60000-5"))], [5, 60000], "перевёрнутый диапазон нормализуется");
  assert.deepStrictEqual([...I(P("77"))], [77, 77]);
  assert.strictEqual(I(P("")), null);
  assert.strictEqual(I(P("abc")), null);
  assert.strictEqual(I(null), null);
});

/* ── Docs: awg31Args — range<uint16> ── */

test("v2.9.1: awg31Args — значения обрезаются до 65535", () => {
  const { wsgui } = loadApp({ nlOs: "Linux" });
  wsgui.S.cfg.obf.cpa = "27-97";
  wsgui.S.cfg.obf.rekeyAfter = "99999";
  wsgui.S.cfg.obf.rekeyTo = "6-9";
  wsgui.S.cfg.obf.rejectAfter = "70000-80000";
  wsgui.S.cfg.obf.keepaliveTo = "9-16";
  wsgui.S.cfg.obf.maxHs = "18-26";
  const args = wsgui.awg31Args();
  assert.ok(args.includes("-padding 27-97"), args.join(" "));
  assert.ok(args.includes("-rekey-after 65535"), args.join(" "));
  assert.ok(args.includes("-rekey-timeout 6-9"));
  assert.ok(args.includes("-reject-after 65535-65535"));
  assert.ok(!args.some((x) => /-[a-z-]+ \d{6,}/.test(x)), "нет значений длиннее 5 цифр");
});

/* ── Docs: HeaderProtectionKey ── */

test("v2.9.1: анализатор — defaultH + HP-ключ = штатная схема AWG 3.1 по Docs", () => {
  const { wsgui } = loadApp({ nlOs: "Linux" });
  const iface = { privatekey: KEY, s1: "16", s2: "16", s3: "16", s4: "16",
    h1: "1", h2: "2", h3: "3", h4: "4", headerprotectionkey: KEY };
  const version = wsgui.awgDetectVersion(iface);
  assert.strictEqual(version.ver, "awg31");
  const checks = wsgui.awgRunChecks(iface, { publickey: KEY }, version);
  const h = checks.find((c) => c.title === "an.t.h");
  assert.strictEqual(h.status, "pass", "H=1/2/3/4 при HP — не fail");
  assert.strictEqual(h.detail.k, "an.d.h.hpstd");
  const hp = checks.find((c) => c.title === "an.t.hp");
  assert.strictEqual(hp.status, "pass", "валидный 32-байтный base64-ключ");
  assert.strictEqual(hp.detail.k, "an.d.hp.ok");
  const hps = checks.find((c) => c.title === "an.t.hps");
  assert.strictEqual(hps, undefined, "S1–S4 = 16 ≥ 12 — замечаний нет");
  const custh = checks.find((c) => c.title === "an.t.hpcusth");
  assert.strictEqual(custh, undefined, "стандартные H при HP — замечания нет");
});

test("v2.9.1: анализатор — битый HP-ключ = warn", () => {
  const { wsgui } = loadApp({ nlOs: "Linux" });
  const iface = { privatekey: KEY, headerprotectionkey: "short", h1: "5-60000", h2: "60005-120000", h3: "120005-180000", h4: "180005-240000" };
  const version = wsgui.awgDetectVersion(iface);
  const checks = wsgui.awgRunChecks(iface, { publickey: KEY }, version);
  const hp = checks.find((c) => c.title === "an.t.hp");
  assert.strictEqual(hp.status, "warn");
  assert.strictEqual(hp.detail.k, "an.d.hp.badkey");
  const custh = checks.find((c) => c.title === "an.t.hpcusth");
  assert.ok(custh && custh.status === "info", "пользовательские H при HP — подсказка про рекомендацию Docs");
});

test("v2.9.1: анализатор — HP без S1–S4 и с малым Sx", () => {
  const { wsgui } = loadApp({ nlOs: "Linux" });
  const ifaceNoS = { privatekey: KEY, headerprotectionkey: KEY };
  let checks = wsgui.awgRunChecks(ifaceNoS, { publickey: KEY }, wsgui.awgDetectVersion(ifaceNoS));
  let hps = checks.find((c) => c.title === "an.t.hps");
  assert.ok(hps && hps.status === "warn" && hps.detail.k === "an.d.hp.nos", "нет ни одного Sx — warn");

  const ifaceSmall = { privatekey: KEY, headerprotectionkey: KEY, s1: "8", s2: "16" };
  checks = wsgui.awgRunChecks(ifaceSmall, { publickey: KEY }, wsgui.awgDetectVersion(ifaceSmall));
  hps = checks.find((c) => c.title === "an.t.hps");
  assert.ok(hps && hps.status === "warn" && hps.detail.k === "an.d.hp.small", "S1=8 < 12 — warn");
  assert.ok(hps.value.includes("8"), "в значении перечислены малые Sx");

  const ifacePart = { privatekey: KEY, headerprotectionkey: KEY, s1: "16", s2: "16" };
  checks = wsgui.awgRunChecks(ifacePart, { publickey: KEY }, wsgui.awgDetectVersion(ifacePart));
  hps = checks.find((c) => c.title === "an.t.hps");
  assert.ok(hps && hps.detail.k === "an.d.hp.part", "заданы не все Sx — warn (неполное покрытие)");
});

/* ── Docs: пересечение H1–H4 запрещено ── */

test("v2.9.1: анализатор — пересечение H1–H4 = fail", () => {
  const { wsgui } = loadApp({ nlOs: "Linux" });
  const iface = { privatekey: KEY, s1: "16", s2: "16",
    h1: "5-60000", h2: "60000-120000", h3: "120005-180000", h4: "180005-240000" };
  const checks = wsgui.awgRunChecks(iface, { publickey: KEY }, wsgui.awgDetectVersion(iface));
  const ov = checks.find((c) => c.title === "an.t.hoverlap");
  assert.ok(ov, "проверка появилась");
  assert.strictEqual(ov.status, "fail");
  assert.ok(String(ov.value).includes("H1↔H2"), String(ov.value));
});

test("v2.9.1: анализатор — штатные H-диапазоны 2.0 без пересечений = чисто", () => {
  const { wsgui } = loadApp({ nlOs: "Linux" });
  const ranges = wsgui.awgRandomHRanges(); // 5-60000 / 60005-120000 / …
  const iface = { privatekey: KEY, s1: "16", s2: "16", h1: ranges[0], h2: ranges[1], h3: ranges[2], h4: ranges[3] };
  const checks = wsgui.awgRunChecks(iface, { publickey: KEY }, wsgui.awgDetectVersion(iface));
  assert.strictEqual(checks.find((c) => c.title === "an.t.hoverlap"), undefined, "пересечений нет — проверки нет");
});

/* ── Docs: RandomTrailers при неравных S1–S4 ── */

test("v2.9.1: анализатор — RandomTrailers с неравными Sx = info", () => {
  const { wsgui } = loadApp({ nlOs: "Linux" });
  const iface = { privatekey: KEY, randomtrailers: "on", s1: "16", s2: "17", s3: "18", s4: "19" };
  const checks = wsgui.awgRunChecks(iface, { publickey: KEY }, wsgui.awgDetectVersion(iface));
  const rt = checks.find((c) => c.title === "an.t.rt");
  assert.ok(rt && rt.status === "info" && rt.detail.k === "an.d.rt.unequal");
});

test("v2.9.1: анализатор — RandomTrailers с равными Sx или выключенный — тишина", () => {
  const { wsgui } = loadApp({ nlOs: "Linux" });
  const ifaceEq = { privatekey: KEY, randomtrailers: "on", s1: "16", s2: "16", s3: "16", s4: "16" };
  let checks = wsgui.awgRunChecks(ifaceEq, { publickey: KEY }, wsgui.awgDetectVersion(ifaceEq));
  assert.strictEqual(checks.find((c) => c.title === "an.t.rt"), undefined);
  const ifaceOff = { privatekey: KEY, s1: "16", s2: "17", s3: "18", s4: "19" };
  checks = wsgui.awgRunChecks(ifaceOff, { publickey: KEY }, wsgui.awgDetectVersion(ifaceOff));
  assert.strictEqual(checks.find((c) => c.title === "an.t.rt"), undefined, "RandomTrailers off — проверки нет");
});
