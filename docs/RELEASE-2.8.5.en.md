# WarpScoutGUI 2.8.5 — network guard + warpscout 0.18.0

English | [Русский](RELEASE-2.8.5.md)

WarpScoutGUI 2.8.5 has two items: the warpscout core in the packages is updated
to 0.18.0 (find-junk with a custom first packet), and a new feature — the
"network guard", an idea borrowed from the Throne WARP scanner
(throneproj/Throne, WarpWorker): after an empty scan the app itself tells a
dead range from a dead network. Data formats are unchanged: reports, configs,
the account, history and backups are fully compatible with 2.8.4 and earlier.

## What changed

- **The network guard.** If a scan finished on its own and found no working
  endpoints, the app makes a quick TCP check (up to 2.5 s per target) of
  external targets and, via a toast plus a line in the scan log, suggests the
  cause: "The network is fine: {n}/{m} targets answer — most likely the range
  is dead, the filter is harsh, or the endpoints were rejected — try another
  I1 profile, find-junk, or MASQUE"; "The network is mostly fine: {n}/{m}";
  "None of the {m} targets answers — the internet or outgoing TCP looks
  unavailable". The default targets are Yandex DNS (77.88.8.8 / 77.88.8.88 /
  77.88.8.7 :443) and AliDNS (223.5.5.5:443); 1.1.1.1 and 8.8.8.8 are
  deliberately not used — they are often unreachable from Russia and would
  produce a false "the network is dead". The list is editable — a new
  "Network guard" card in Settings: a toggle, the target field (ip:port, up
  to 8), a "Check now" button and a status line with the date of the last
  check. The check channel: Windows — powershell -EncodedCommand (TcpClient +
  ConnectAsync with a timeout; base64 UTF-16LE removes all quoting problems),
  Linux/macOS — nc -z -w 3 with a fallback of timeout 3 + bash /dev/tcp (a
  bare /dev/tcp without a timeout hangs for ~2 min on silently dropping hosts
  — verified), Android — no check. In the I1 auto-pick chain the check runs
  only on the final attempt; it does not block the scan (fire-and-forget).
  Targets go through parseEndpoint — command injection is excluded; the
  settings live in a separate localStorage key.

- **warpscout 0.18.0 in the packages + find-junk with a custom I1.** The core
  pin (deps.json) is raised to 0.18.0 — the packages of all platforms carry
  the new core. From the core release notes: `find-junk` now accepts `-i1`
  (including `-i1 none`) — the find-junk card gained an "I1 source" picker:
  "Generator (-gen-i1)" (the default, as before), "Raw I1 (-i1)" — a template
  field in the `<b 0x…><r N>` format (validated; ready-made packets come, for
  example, from SagePtr's mini QUIC Generator — its ported code is the core's
  built-in "quic" profile), and "No I1 (-i1 none)". Plus a hint in the
  "AmneziaWG obfuscation" card: since 0.18 the 3.1 config ships with padding
  16-128 and random-trailers on by default — the CLI adds them itself for
  scans and generated configs, the GUI does not pass those flags (they stay
  blocked in "Custom CLI flags" — the timings of scan/check/socks must match),
  the old behavior is reachable only from the console:
  `-padding 0 -random-trailers=false`.

## Per-platform changes (2.8.5)

| Platform | Changes |
|---|---|
| **Windows (win64)** | Shared resources (network guard, find-junk -i1); warpscout core updated: 0.17.0 → 0.18.0. |
| **Linux (linux64)** | Shared resources; warpscout core 0.17.0 → 0.18.0. |
| **Linux (linux-arm64)** | Shared resources; warpscout core 0.17.0 → 0.18.0. |
| **macOS (mac-arm64)** | Shared resources; warpscout core 0.17.0 → 0.18.0. |
| **macOS (mac-x64)** | Shared resources; warpscout core 0.17.0 → 0.18.0. |
| **Android (apk)** | Shared resources (network guard, find-junk -i1); warpscout core 0.17.0 → 0.18.0; versionCode 20805. |

## Checks

- Tests: 168, all green (`node --test desktop-app/tests/*.test.js`).

- check-i18n: OK (new dictionary keys: scan.obf.16, tools.30–38, ng.00–10d).

- gen-version --check: OK 2.8.5; verify-deps: OK (the warpscout pin is 0.18.0).

## Release status

This release is a full release (prerelease=false, make_latest=true):
releases/latest returns 2.8.5 — the "⬆ WarpScoutGUI 2.8.5" banner will trigger
for users of 2.7.3/2.8.x.
