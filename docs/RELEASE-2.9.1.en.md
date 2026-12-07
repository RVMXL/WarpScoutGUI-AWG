# WarpScoutGUI 2.9.1 — update links, net guard behind whitelists, AmneziaWG Docs conformance

English | Русский: [RELEASE-2.9.1.md](RELEASE-2.9.1.md)

WarpScoutGUI 2.9.1 is a targeted patch driven by user feedback: update
notification links are split (warpscout → the warpscout release, GUI → the GUI
release), the net guard now distinguishes "no network" from "whitelist
filtering" (verified on Beeline mobile), the obfuscation buttons share one
style, and the analyzer is checked against the official AmneziaWG
documentation ([docs.amnezia.org](https://docs.amnezia.org/ru/documentation/amnezia-wg/)).
The bundle ships the warpscout 0.19.0 core. Data formats did not change:
reports, configs, account, history, backups — fully compatible with 2.9.0
and earlier.

## What changed

- **Update links split.** The "⬆ warpscout {v} — update available" row in the
  status line used to open the GUI releases page (a v2.7.3 decision) — but the
  row is about the core, and its releases live under vernette. The click now
  opens the latest warpscout release
  ([vernette/warpscout/releases/latest](https://github.com/vernette/warpscout/releases/latest)),
  while the separate "⬆ WarpScoutGUI" row keeps pointing at GUI releases. The
  tooltip is rewritten to match.

- **warpscout 0.19.0 core in the bundles.** The `deps.json:warpscout.version`
  pin is raised 0.18.0 → 0.19.0 — all six platform packages (win64, linux64,
  linux-arm64, mac-arm64, mac-x64, android) carry the new core, SHA-256 pins
  recomputed. Core release highlights (vernette notes): `-conf-type xray`
  (WireGuard/MASQUE/AmneziaWG outbounds, incl. 3x-ui) and `-conf-type
  sing-box` (wg only), a redrawn console summary, report columns ordered as
  the console (LOCATION last). The GUI parses reports by header names and via
  `-stream-json`, so column reordering changes nothing; the new `-conf-type`
  values are not exported by the GUI yet (the CLI flag stays available via
  "Custom CLI flags").

- **Net guard v2 — whitelists.** The v2.8.5 default targets (77.88.8.8 /
  77.88.8.88 / 77.88.8.7 / 223.5.5.5 over TCP 443) stay silent behind TSPU
  whitelist filtering — resolvers do not answer on 443 there, so the guard
  reported "nothing answered" even on a working internet (verified by the
  user: Beeline mobile, with a system-proxy VPN and without). The new default
  is two-tier: `ya.ru:443` and `mail.ru:443` (sites kept on Russian
  whitelists — they answer even under strict filtering) plus `77.88.8.8:53`
  and `223.5.5.5:53` (transit to resolvers over TCP DNS). The verdict now
  distinguishes three states: 0 answers — no network/outgoing TCP; partial
  answers — the network is alive but arbitrary TCP is filtered (nothing for
  the scan to reach); all answer — everything is fine. A stored target list
  that was never customized silently migrates to the new default; custom
  lists are untouched. POSIX check: nc and /dev/tcp are now chained (nc
  without -z, busybox, no longer disables the fallback). A watchdog (~26 s)
  wraps the check run: a hung check no longer blocks "Check now" until
  restart. Hint texts updated.

- **Obfuscation buttons — one style.** "Import I1 from .conf", "Clear I1",
  "H-ranges 2.0" and "🎲 HeaderProtectionKey" moved from the muted (ghost)
  style to the accent style — same as "I1 from scanning", "I1 generator" and
  "Import .conf wholesale" (user request: the gray buttons read as labels,
  not buttons).

- **AmneziaWG Docs conformance**
  ([docs.amnezia.org/ru/documentation/amnezia-wg](https://docs.amnezia.org/ru/documentation/amnezia-wg/)).
  Gaps found in the analyzer and fixed:
  1. *H1–H4 overlap* — the Docs forbid it ("the H1–H4 ranges must not
     overlap"). New "H1–H4 overlap" check — "fail" listing the crossing
     pairs; the stock 2.0 ranges (5-60000 … 180005-240000) pass clean.
  2. *H1–H4 = 1/2/3/4 with HeaderProtectionKey* — the analyzer used to flag
     "fail" (WireGuard default), but the Docs explicitly recommend this
     combination for AWG 3.1: custom headers are disabled and Header
     Protection hides the packet types. Now "pass" with an explanation;
     without an HP key the 1–4 default is still "fail".
  3. *Header Protection requirements*: a key that is not a 32-byte base64 —
     "warn"; HP set while S1–S4 are missing or below 12 — "warn" (Docs: the
     nonce comes from the first 12 bytes of the S1–S4 prefix); HP set with
     custom headers — a hint about the Docs recommendation.
  4. *RandomTrailers* — the Docs recommend equal S1=S2=S3=S4 (random-size
     packets are easy to mistype): a hint appears when they differ.
  5. *Timings/padding* for `-p awg31` are clamped to `range<uint16>`
     (0–65535) — a typo in a field can no longer reach the CLI as an invalid
     value.
  A pure `awgHInterval` helper is exported to the debug hook.

- **Small things**: the "More" tab footer shows the live warpscout version
  (it used to be a hardcoded "warpscout v0.18.0"); the demo mode shows the
  bundled 0.19.0 core.

- **Tests**: 184, all green (+16 over 168 — net guard: domain defaults,
  old-default migration, nc → /dev/tcp chain, report parsing; Docs checks:
  HP key / S1–S4 ≥ 12 / H overlap / defaultH+HP / RandomTrailers; the
  range&lt;uint16&gt; clamp in awg31Args). check-i18n OK (936 entries),
  gen-version --check OK.

- **Compatibility**: data formats did not change — scan command, reports,
  configs, account, history and backups untouched; the guard target migration
  happens inside the existing `wsg.netGuard.v1` localStorage key, no new keys.
