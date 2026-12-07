/* ═══ WSG · 19-awg-meta — проверки и утилиты обфускации AWG (v2.9.0) ═══
   Порт src/core/awg-meta.ts + obfuscation.ts из limeflash/warpgen-amnezia (MIT),
   у которого сами расчёты взяты из hoaxisr/awg-manager (MIT). Адаптировано под
   нашу грамматику тегов (07-config-presets: normI1Store/normI1Tag) и наши ключи
   версий конфига (wg / awg15 / awg20 / awg31).
   Здесь живёт:
     • расчёт размера CPS-паттерна и цепочки I1–I5 — жёсткий лимит AmneziaWG
       4096 байт: превышение → конфиг отвергается демоном (breaks the config);
     • правило S1 + 56 ≠ S2 (совпадение делает пакеты предсказуемыми);
     • H-диапазоны AWG 2.0 (случайное значение на соединение) и парсер
       значений H «число | a-b»;
     • потолок MTU по поколению (обфускация съедает бюджет пакета);
     • генератор HeaderProtectionKey (ChaCha20-ключ 32 байта base64, AWG 3.1).
   Чистые функции — без DOM и WebCrypto-subtle (для тестового харнесса). */
"use strict";

  /* лимит AmneziaWG на суммарный размер цепочки I1–I5 */
  const AWG_CPS_MAX_BYTES = 4096;

  /* размер одного CPS-паттерна в байтах payload'а:
     <b 0x…> → hex/2; <r|rc|rd N> → N (случайные байты/символы/цифры);
     <c> → 4 (счётчик), <t> → 4 (timestamp); <d|ds|dz> → 0 (заполнители демона).
     Значение предварительно канонизируется normI1Store (компактные «<b0x…>»,
     мультиблочные цепочки, кавычки-артефакты). */
  function awgPatternBytes(v) {
    const s = typeof normI1Store === "function" ? normI1Store(v) : String(v == null ? "" : v).replace(/\s+/g, "");
    if (!s) return 0;
    let total = 0;
    const re = /<([^<>]*)>/g;
    let m;
    while ((m = re.exec(s)) !== null) {
      const fields = m[1].trim().split(/\s+/).filter(Boolean);
      if (!fields.length) continue;
      const tag = fields[0];
      const arg = fields.slice(1).join(" ");
      if (tag === "b") {
        const hex = arg.replace(/0x/gi, "");
        if (hex && /^[0-9a-fA-F]+$/.test(hex)) total += hex.length / 2;
      } else if (tag === "r" || tag === "rc" || tag === "rd") {
        const n = parseInt(arg, 10);
        if (Number.isFinite(n) && n > 0) total += n;
      } else if (tag === "c" || tag === "t") {
        total += 4;
      }
      // d/ds/dz и неизвестные теги — не считаем (демон сам скажет, если что)
    }
    return total;
  }

  /* суммарный размер цепочки I1–I5 */
  function awgChainSize(packets) {
    const keys = ["i1", "i2", "i3", "i4", "i5"];
    let total = 0;
    for (const k of keys) total += awgPatternBytes(packets && packets[k]);
    return total;
  }

  /* проверка цепочки: { bytes, limit, ok } */
  function awgChainCheck(packets) {
    const bytes = awgChainSize(packets);
    return { bytes, limit: AWG_CPS_MAX_BYTES, ok: bytes < AWG_CPS_MAX_BYTES };
  }

  /* правило AmneziaWG: S1 + 56 ≠ S2 (иначе размер Init совпадает с Response) */
  function awgS1S2Conflict(s1, s2) {
    const a = parseInt(s1, 10), b = parseInt(s2, 10);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
    return a + 56 === b;
  }

  /* H-диапазоны AWG 2.0 (порт randomHRanges): «5-60000» … «180005-240000» */
  function awgRandomHRanges() {
    const span = 60000;
    return [1, 2, 3, 4].map((i) => (i - 1) * span + 5 + "-" + i * span);
  }

  /* разбор значения H: { val, isRange, raw } — «a-b» или число */
  function awgParseHValue(v) {
    const s = String(v == null ? "" : v).trim();
    if (!s) return { val: null, isRange: false, raw: null };
    const rm = /^(\d+)-(\d+)$/.exec(s);
    if (rm) return { val: parseInt(rm[1], 10), isRange: true, raw: s };
    const n = parseInt(s, 10);
    return { val: Number.isNaN(n) ? null : n, isRange: false, raw: s };
  }

  /* v2.9.1 (Docs AmneziaWG): интервал значения H — [a,b] для «a-b», [a,a] для
     числа, null для пустого/битого. Для проверки пересечения H1–H4
     («диапазоны H1–H4 не должны пересекаться между собой»). */
  function awgHInterval(h) {
    if (!h || h.raw === null || h.val === null) return null;
    if (h.isRange) {
      const em = /^(\d+)-(\d+)$/.exec(String(h.raw));
      if (!em) return null;
      const a = parseInt(em[1], 10), b = parseInt(em[2], 10);
      return a <= b ? [a, b] : [b, a];
    }
    return [h.val, h.val];
  }

  /* потолок MTU по поколению (наши ключи ver): обфускация добавляет overhead */
  function awgMtuCeiling(ver) {
    switch (ver) {
      case "wg": return 1420;
      case "awg15": return 1360;
      case "awg20": return 1320;
      case "awg31": return 1300;
      default: return 1380;
    }
  }

  /* ChaCha20-ключ для HeaderProtectionKey: 32 случайных байта → base64 */
  function awgGenHpKey() {
    const b = new Uint8Array(32);
    crypto.getRandomValues(b);
    let bin = "";
    for (let i = 0; i < b.length; i++) bin += String.fromCharCode(b[i]);
    return btoa(bin);
  }
