/* ═══ WSG · 17-quic-mask — генератор валидного QUIC Initial для маски I1 (v2.9.0) ═══
   Порт src/core/quic.ts из limeflash/warpgen-amnezia (MIT), который сам является
   портом lib/quic.ts из nellimonix/warp-config-generator-vercel (тот восходит к
   warp-generator.github.io quic.js). Строит НАСТОЯЩИЙ QUIC Initial-пакет под
   заданный SNI: HKDF-вывод initial-секретов (RFC 8446/9001 через HMAC-SHA256),
   AES-GCM шифрование CRYPTO-фрейма с ClientHello (только SNI) и header
   protection (AES-CBC, один блок с нулевым IV — вместо отсутствующего в
   WebCrypto ECB). DPI видит корректный QUIC-хендшейк, а не фейк — маска
   проходит фильтры заметно лучше синтетики.
   Отличия от апстрима: вырезана ветка cutSettings (в generateQuicMask она
   вычисляется, но не используется — мёртвый код); добавлена проверка
   доступности crypto.subtle (в webview Neutralino ресурсы отдаются с
   127.0.0.1 — secure context, subtle есть; при file:-режиме его может не быть —
   тогда честная ошибка, а не падение).
   Только WebCrypto, ноль зависимостей. Асинхронность обязательна: весь шифро-
   вывод через Promise интерфейса SubtleCrypto. */
"use strict";

  /* ── salt QUIC v1 (RFC 9001, §5.2) ── */
  const QUIC_SALT = new Uint8Array([
    0x38, 0x76, 0x2c, 0xf7, 0xf5, 0x59, 0x34, 0xb3, 0x4d, 0x17, 0x9a, 0xe6, 0xa4, 0xc8, 0x0c, 0xad,
    0xcc, 0xbb, 0x7f, 0x0a,
  ]);

  let quicHmacKeyPromise = null; void quicHmacKeyPromise; // упразднено: раньше кэшировал salt-CryptoKey (см. quicHmac)

  function quicAvailable() {
    return !!(typeof crypto !== "undefined" && crypto && crypto.subtle && typeof crypto.subtle.importKey === "function");
  }

  function quicRandom(n) {
    const b = new Uint8Array(n);
    crypto.getRandomValues(b);
    return b;
  }

  /* str8/str16 — длина префиксом (1/2 байта, big-endian) */
  function quicStr8(data) {
    if (!data) return new ArrayBuffer(1);
    const input = typeof data === "string" ? new TextEncoder().encode(data) : quicU8(data);
    const out = new Uint8Array(input.byteLength + 1);
    new DataView(out.buffer).setUint8(0, input.byteLength);
    out.set(input, 1);
    return out.buffer;
  }
  function quicStr16(data) {
    if (!data) return new ArrayBuffer(2);
    const input = typeof data === "string" ? new TextEncoder().encode(data) : quicU8(data);
    const out = new Uint8Array(input.byteLength + 2);
    new DataView(out.buffer).setUint16(0, input.byteLength, false);
    out.set(input, 2);
    return out.buffer;
  }

  /* QUIC varint (2 старших бита — размер кодирования) */
  function quicVarint(x) {
    if (x < 0x40) return new Uint8Array([x]).buffer;
    if (x < 0x4000) {
      const r = new Uint8Array(2);
      new DataView(r.buffer).setUint16(0, x, false);
      r[0] |= 0x40;
      return r.buffer;
    }
    if (x < 0x40000000) {
      const r = new Uint8Array(4);
      new DataView(r.buffer).setUint32(0, x, false);
      r[0] |= 0x80;
      return r.buffer;
    }
    const r = new Uint8Array(8);
    new DataView(r.buffer).setBigUint64(0, BigInt(x), false);
    r[0] |= 0xc0;
    return r.buffer;
  }
  function quicVarintLen(x) {
    if (x < 0x40) return 1;
    if (x < 0x4000) return 2;
    if (x < 0x40000000) return 4;
    return 8;
  }

  function quicU8(buf) {
    if (buf instanceof Uint8Array) return buf;
    return new Uint8Array(buf);
  }
  function quicHex(buf) {
    const a = quicU8(buf);
    let s = "";
    for (let i = 0; i < a.length; i++) s += a[i].toString(16).padStart(2, "0");
    return s;
  }
  function quicConcat(parts, before, after) {
    const u = parts.map((p) => quicU8(p));
    const total = u.reduce((acc, p) => acc + p.byteLength, (before || 0) + (after || 0));
    const out = new Uint8Array(total);
    let off = before || 0;
    for (const p of u) { out.set(p, off); off += p.byteLength; }
    return out.buffer;
  }
  function quicXor(dst, src, dstOff, srcOff, len) {
    const d = quicU8(dst), s = quicU8(src);
    for (let i = 0; i < len; i++) d[dstOff + i] ^= s[srcOff + i];
  }

  async function quicHmac(key, buf) {
    // key — всегда сырые байты (BufferSource); importKey на каждый вызов: CryptoKey
    // как глобал есть не везде (Node/sandbox), а цена импорта мизерная (генерация
    // одной маски — единицы вызовов)
    const cryptoKey = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    return crypto.subtle.sign("HMAC", cryptoKey, buf);
  }

  /* HKDF-Expand-Label (TLS 1.3): [len(u16)] label "tls13 "+label, context, 0x01 */
  async function quicDeriveSecret(key, length, label, context) {
    const data = quicConcat([quicStr8("tls13 " + label), quicStr8(context || ""), new Uint8Array([0x01])], 2);
    new DataView(data).setUint16(0, length, false);
    const mac = await quicHmac(key, data);
    return mac.slice(0, length);
  }

  async function quicEncryptPayload(key, payload, iv, aad) {
    const cryptoKey = await crypto.subtle.importKey("raw", key, { name: "AES-GCM", length: 128 }, false, ["encrypt"]);
    return crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad, tagLength: 128 }, cryptoKey, payload);
  }

  /* HP-маска: ECB в WebCrypto нет — шифруем один блок AES-CBC с нулевым IV */
  async function quicHpMask(key, sample) {
    const cryptoKey = await crypto.subtle.importKey("raw", key, { name: "AES-CBC", length: 128 }, false, ["encrypt"]);
    return crypto.subtle.encrypt({ name: "AES-CBC", iv: new ArrayBuffer(16) }, cryptoKey, sample);
  }

  /* раскладка длин: хедер, паддинг, общий размер (хвост от pkn ≥ 20 байт для HP-ключа) */
  function quicMeasureLengths(dcidLen, scidLen, tokenLen, pknLen, payloadLen, padto) {
    const baseHeader = 8 + dcidLen + scidLen + tokenLen + pknLen;
    const TAG = 16;
    let padding = 0;
    const lenSize = () => quicVarintLen(pknLen + payloadLen + padding + TAG);
    const overall = () => baseHeader + lenSize() + payloadLen + padding + TAG;
    let total = overall();
    if (total < padto) {
      padding = padto - total;
      while (padding && overall() > padto) padding--;
      if (overall() < padto) padding++;
      total = overall();
    }
    if (pknLen + payloadLen + padding + TAG < 20) {
      padding = 20 - pknLen - payloadLen - TAG;
      total = overall();
    }
    return { total, header: baseHeader + lenSize(), padding };
  }

  /* сборка QUIC Initial: хедер + вывод ключей + GCM-шифрование + header protection */
  async function quicInitial(dcid, scid, token, pkn, payload, padto) {
    const lens = quicMeasureLengths(dcid.byteLength, scid.byteLength, token.byteLength, pkn.byteLength, payload.byteLength, padto);
    const header = quicConcat([
      new Uint8Array([0xc0 | (pkn.byteLength - 1), 0, 0, 0, 1]), // long header + версия 1
      quicStr8(dcid),
      quicStr8(scid),
      quicStr8(token),
      quicVarint(pkn.byteLength + payload.byteLength + lens.padding + 16),
      pkn,
    ]);
    if (!quicAvailable()) throw new Error("crypto.subtle unavailable");
    const initSecret = await quicHmac(QUIC_SALT, dcid);
    const clientSecret = await quicDeriveSecret(initSecret, 32, "client in");
    const quicKey = await quicDeriveSecret(clientSecret, 16, "quic key");
    const quicIv = await quicDeriveSecret(clientSecret, 12, "quic iv");
    const quicHp = await quicDeriveSecret(clientSecret, 16, "quic hp");
    quicXor(quicIv, pkn, 12 - pkn.byteLength, 0, pkn.byteLength); // nonce ^= PKN (младшие байты)
    const padded = quicConcat([payload], 0, lens.padding);
    const encrypted = await quicEncryptPayload(quicKey, padded, quicIv, header);
    const mask = new Uint8Array(await quicHpMask(quicHp, encrypted.slice(4 - pkn.byteLength, 20 - pkn.byteLength)));
    mask[0] &= 0x0f;
    quicXor(header, mask, 0, 0, 1);
    quicXor(header, mask, header.byteLength - pkn.byteLength, 1, pkn.byteLength);
    return quicConcat([header, encrypted]);
  }

  function quicCryptoFrame(data, offset) {
    return quicConcat([new Uint8Array([0x06]), quicVarint(offset || 0), quicVarint(data.byteLength), data]);
  }
  function quicTlsExt(code, content) {
    const result = quicConcat([content], 4);
    const view = new DataView(result);
    view.setUint16(0, code, false);
    view.setUint16(2, content.byteLength, false);
    return result;
  }
  function quicTlsExtSni(sni) {
    const sniBuf = quicStr16(sni);
    const ext = quicConcat([sniBuf], 3);
    const view = new DataView(ext);
    view.setUint16(0, sniBuf.byteLength + 1, false);
    view.setUint8(2, 0); // server_name
    return quicTlsExt(0, ext);
  }
  /* ClientHello, несущий только SNI (версия 3.3, 32 случайных байта) */
  function quicClientHelloSni(sni) {
    const random = quicRandom(32);
    const payload = quicConcat(
      [new Uint8Array([0x03, 0x03]), random, new Uint8Array([0, 0, 0, 0]), quicStr16(quicTlsExtSni(sni))],
      4,
    );
    const view = new DataView(payload);
    view.setUint32(0, payload.byteLength - 4, false); // длина handshake
    view.setUint8(0, 0x01); // ClientHello
    return payload;
  }

  /* v2.9.0 (порт nellimonix → limeflash): валидный QUIC Initial под SNI → «<b 0x…>».
     Уровень разбиения 4 (как в апстриме): CRYPTO-фрейм режется на два — заголовок
     ClientHello отдельно, остальное с offset 38 (пропустив нули legacy-полей).
     ОТЛИЧИЕ от апстрима: паддинг до 1200 Б (RFC 9000: датаграмма с Initial должна
     быть ≥ 1200 Б — настоящий Chrome-Initial ≈ 1229 Б, реальные захваты ≈ 1278 Б).
     Апстрим шлёт unpadded (~50 Б) — такие мелкие «Initial» DPI отбраковывает как
     аномалию. С паддингом размер маски совпадает с живым трафиком. */
  async function quicGenerateMask(domain) {
    const sni = String(domain == null ? "" : domain).trim();
    if (!sni) throw new Error("empty sni");
    if (!quicAvailable()) throw new Error("crypto.subtle unavailable");
    const dcid = quicRandom(1);
    const scid = new Uint8Array(0);
    const token = new Uint8Array(0);
    const pkn = new Uint8Array([0]);

    const clientHello = quicClientHelloSni(sni);
    const cutPresets = { 4: [0, 1, 38, Infinity, 0, true] };
    const [p1s, p1e, p2s, p2e, dropTail, skipZeroes] = cutPresets[4];
    const chU8 = new Uint8Array(clientHello);
    let s2 = p2s;
    if (skipZeroes) while (chU8[s2] === 0) s2++;
    const payload = quicConcat([
      quicCryptoFrame(clientHello.slice(p1s, Math.min(p1e, clientHello.byteLength)), p1s),
      quicCryptoFrame(clientHello.slice(s2, p2e === Infinity ? clientHello.byteLength : p2e), s2),
    ]);
    void dropTail; // cutSettings в апстриме вычисляются, но не используются — опущены

    const packet = await quicInitial(dcid, scid, token, pkn, payload, 1200); // RFC 9000: ≥1200 Б
    return "<b 0x" + quicHex(packet) + ">";
  }
