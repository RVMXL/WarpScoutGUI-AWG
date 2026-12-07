# WarpScoutGUI 2.9.0 — I1 mask generator + config analyzer

English | [Русский](RELEASE-2.9.0.md)

WarpScoutGUI 2.9.0 ships two big blocks on the Config tab, ported from the
[limeflash/warpgen-amnezia](https://github.com/limeflash/warpgen-amnezia)
project (WarpGen, MIT; which itself builds onnellimonix/warp-config-generator-vercel
and hoaxisr/awg-manager): an **I1 mask generator** and a **config analyzer**.
Data formats are unchanged: reports, configs, the account, history and backups
are fully compatible with 2.8.5 and earlier.

## What changed

- **I1 mask generator** (the "🎲 I1 generator" button in the "Obfuscation
  parameters" card → a panel with presets). Three mask sources, by quality:
  1. *Real-traffic captures* (the most reliable): packets of live connections
     carried over verbatim from WarpGen's `i1-captures.ts` — QUIC handshakes of
     warpgen.net, ya.ru, Cloudflare, Google, 195.85.59.162, 87.245.197.142 and
     the DNS replies of Yandex (Kinopoisk) and web.max.ru; the data is synced
     byte-for-byte by the `tools/sync-i1-data.py` script.
  2. *A valid QUIC Initial for an SNI*: the new `17-quic-mask.js` module — a
     port of the WarpGen QUIC generator (nellimonix). It builds a genuine QUIC
     Initial: HKDF derivation of the initial secrets (HMAC-SHA256), AES-GCM
     encryption of the CRYPTO frame carrying a ClientHello (SNI), and header
     protection (AES-CBC with a zero IV). WebCrypto only — no network requests
     from the webview. **A deliberate deviation from upstream**: padding to
     1200 B (RFC 9000 requires a datagram with an Initial to be ≥ 1200 B;
     upstream sends ~50 B unpadded — DPI rejects such tiny "Initials" as an
     anomaly). 12 ready-made SNI presets (ya.ru, vk.com, gosuslugi, sber,
     youtube, discord…) plus any custom domain.
  3. *Standard-protocol synthetics*: builders of a DNS reply (an A record with
     a random address), a STUN request, NTP and a DTLS 1.2 ClientHello — they
     need no WebCrypto, only `getRandomValues`.
  The applied mask goes into the config's `I1` line and into every export
  (Clash, mihomo, WireSock); the mask size is shown in a toast, "Copy" puts it
  on the clipboard. QUIC presets honestly probe `crypto.subtle` and, when it is
  missing, suggest captures/DNS (in the demo mode and under a file: launch).

- **Config analyzer** (the "Config analyzer" card next to the preview). A port
  of WarpGen's `analyzer.ts` (logic — hoaxisr/awg-manager, pumbax/awg-analyzer):
  it detects the AWG generation (WireGuard / 1.0 / 1.5 / 2.0 / 3.1) and the
  protocol the I1 mimics (QUIC / TLS / DTLS / DNS / SIP / HTTP / STUN), computes
  three scores — overall (0–100), stealth (0–100), DPI detectability (3–92) —
  and prints per-parameter checks with points: PrivateKey/PublicKey/PresharedKey,
  Jc and Jmin/Jmax, S1/S2 (plus the S1+56 = S2 conflict), S3/S4, H1–H4 (the 1–4
  default is a "fail", duplicates are a "fail", ranges are a "pass"), issues
  inside I1 (a first tag other than `<b>`, `<r>` ≥ 1000, the outdated `<c>`,
  a wrong first protocol byte), the I1–I5 chain size against the hard
  AmneziaWG limit of 4096 B, and MTU against the generation ceiling. Below are
  "what to strengthen" hints with quick helpers: the "H ranges 2.0" button
  fills H1–H4 with ranges (5-60000 … 180005-240000), the "🎲
  HeaderProtectionKey" button generates a ChaCha20 key. The analysis is local
  (nothing is sent anywhere), the texts are bilingual (the an.* dictionary —
  ~100 RU/EN keys). After "Import the whole .conf" an open report is
  recomputed automatically; on a language switch it re-renders.

- **Infrastructure**: 4 new modules `js/wsg/17–20` (quic-mask, i1-library,
  awg-meta, analyzer) + the i18n dictionary; the `LICENSE-wargen.txt` license
  in the archives and the README/NOTICE attribution tables (MIT: limeflash,
  hoaxisr, nellimonix); the new `tools/sync-i1-data.py` tool; pure port
  functions exported to the `window.__WSGUI` debug hook.
- **Tests**: 168, all green (the port was smoke-checked manually: a 1200 B
  QUIC mask with QUIC detection and a valid first byte, canonicalization of the
  compact form, WG/1.5/2.0 generation detection, a 6000 B > 4096 B chain
  rejection, a byte-for-byte check of all 8 captures; the CI regression gates
  are unchanged).
- **Compatibility**: no data-format changes — the scan command, reports,
  configs, the account, history and backups are untouched; the generator panel
  and the analyzer card are new DOM nodes (no new localStorage keys).
- **Release status**: a full release (prerelease=false, make_latest=true).
