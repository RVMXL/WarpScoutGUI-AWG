# WarpScoutGUI 2.9.3 — network guard fixed (end-to-end bug), live warpscout version in the sidebar

English | [Русский](RELEASE-2.9.3.md)

WarpScoutGUI 2.9.3 is a fix release driven by two user reports. The headline:
**the network guard never worked** — the screenshot complaint "all targets do
not answer" on any network (mobile and wired, without any whitelists) was not
the ISP's filter but an end-to-end bug in the GUI code itself: the app read a
non-existent field of the `execCommand` result. Second: the desktop sidebar
footer kept showing the static "warpscout v0.18.0" text while the bundled
core is 0.19.0. Along the way the pkg READMEs shipped inside release zips
were actualized (they still said "warpscout v0.18.0" and "Release status:
2.8.5") and the About text was cleaned up. Data formats did not change:
reports, configs, account, history, backups — fully compatible with 2.9.2
and earlier.

## What changed

- **Network guard — end-to-end fix (never worked, since v2.8.5).**
  `Neutralino.os.execCommand` (6.x) resolves to
  `{ pid, stdOut, stdErr, exitCode }` (see `neutralino.d.ts`), but the code
  read a `stdout` field (with legacy `output` as fallback). In the real
  runtime both are `undefined`: the checker's output was lost entirely,
  `netGuardParseOutput` received an empty string and, against the expected
  target list, reported "ok: 0" — on ANY network the guard answered
  "None of the N targets answered" (the on-screen symptom: 18:08, "None of
  the 4 targets…"). Now `stdOut` is read; `output` remains a fallback for
  old shims (the mock) only. The checker itself was always correct —
  Windows PowerShell (`TcpClient.ConnectAsync`, base64 `-EncodedCommand`)
  and POSIX (`nc -z -w 3` → `timeout 3` + `bash /dev/tcp` chained): the
  POSIX script was exercised on a live machine (ya.ru/mail.ru:443,
  77.88.8.8/223.5.5.5:53 — all "ok"), and the `stdOut →
  netGuardParseOutput` chain was verified in a browser with three "ok" and
  one "fail". The guard still never blocks a scan (fire-and-forget) and is
  skipped in demo/Android.

- **The warpscout version in the sidebar is live.** The desktop sidebar
  footer carried a static hardcoded "warpscout v0.18.0" from the markup —
  after the core was raised to 0.19.0 (v2.9.1) the line was lying. The
  warpscout part is now a live `#sidebarWsVer` span filled from
  `S.wsVersion` by `renderStatusWs` (the same mechanism as the "More" tab
  footer since v2.9.1): it shows "warpscout v0.19.0" after a successful
  check, and just "warpscout" when the check fails (the honest status is in
  the statusline right above anyway). `syncSidebarVer` (v2.5.9) was fixed
  too: it assigned `el.textContent`, which WIPED the nested span — now only
  the first text node is replaced and the span survives.

- **About text**: the outdated "(v0.18.0, MIT)" → "(MIT)" — the live core
  version is now visible in the sidebar and the statusline, not in a static
  paragraph.

- **Version**: 2.9.3 (versionCode 20903), cache busters `?v=v2.9.3`,
  `NL_APPVERSION` in the mock, the Android manifest, the pkg READMEs and
  the build-zips `VER` are synchronized by gen-version.py (`--check` green).

- **Tests**: 184, all green; check-i18n OK (234 static texts + 69
  attributes, 0 misses); py_compile gen-version OK; the demo copy
  (`tools/sync-demo.sh`) was rebuilt and checked in a browser: the sidebar
  shows "WARPSCOUT GUI v2.9.3 · warpscout v0.19.0".

- **Compatibility**: data formats did not change — the scan command,
  reports, configs, account, history and backups are untouched; no new
  localStorage keys (the guard still lives in `wsg.netGuard.v1`), the
  user's target list is not reset (the v2.9.1 migrations are untouched).
