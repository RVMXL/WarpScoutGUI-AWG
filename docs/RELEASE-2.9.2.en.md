# WarpScoutGUI 2.9.2 — I1 library in Parameter Search, collapsible generator, unified buttons, config preview

English | Русский: [RELEASE-2.9.2.md](RELEASE-2.9.2.md)

WarpScoutGUI 2.9.2 is a release driven by user feedback. The I1 generator is
now available on the Parameter Search tab as well (the "GUI library" source —
the same masks as the generator on Config), the Config generator button has
been replaced by a collapsible section in the WARP-in-WARP style, regular
buttons share one bordered/filled style, and the config preview now fully
fits vertically, wraps long I1 lines and lets you rename the config by
clicking its name. Data formats did not change: reports, configs, account,
history, backups — fully compatible with 2.9.1 and earlier.

## What changed

- **Parameter Search — the "GUI library" I1 source** ("I1 source" select →
  "GUI library (captures, QUIC, DNS/STUN/NTP/DTLS)"). The tab used to offer
  only the core's command generator `-gen-i1` and raw paste; find-junk can
  now be sent the same mask the generator on Config builds (v2.9.0):
  captures of real traffic (QUIC handshakes of warpgen.net, ya.ru,
  Cloudflare, Google and DNS replies from Yandex/Kinopoisk and web.max.ru),
  a valid QUIC Initial for the chosen SNI (12 ready presets + any custom
  domain), synthetic DNS/STUN/NTP/DTLS. The mask is built GUI-side and goes
  to find-junk as a ready `-i1` packet — the core `-gen-i1` generator is not
  involved. The "No masking" preset → `-i1 none`. QUIC presets honestly
  check `crypto.subtle` and fall back to captures/DNS when it is missing
  (demo mode, file: launch). The domain field applies only to the "Custom
  domain" preset.

- **Config: the I1 generator is a collapsible section.** The "🎲 I1
  generator" button with its pop-up panel (v2.9.0) is replaced by a
  `<details>` section in the style of the "WARP-in-WARP" one on Scan: a
  compact row "🎲 I1 generator — masks, captures, QUIC/DNS/STUN/NTP/DTLS"
  right in the obfuscation parameters zone, expands in place. The contents
  are unchanged — mask presets, SNI/custom domain, "Generate and apply" /
  "⧉ Copy", mask size via toast.

- **Unified style for regular buttons.** The old borderless muted ghost
  looked like a text label rather than a button (user request with a
  screenshot). All regular buttons (btn--ghost/btn--accent) now have a
  border and fill: gray in the dark theme / beige in the light one; on hover
  they get lighter/brighter, when pressed (and in the enabled state) they
  light up orange. The I1 generator buttons ("Generate and apply", "⧉ Copy")
  are switched to the new look too.

- **Config preview — three improvements** (user request):
  1. *Fits fully vertically.* The fixed card height "calc(100vh - 40px)" is
     removed — the pre grows with its content and the whole config text is
     visible without inner scrolling; in the two-column desktop view the
     right column scrolls itself only when the cards are actually taller
     than the viewport (the pre is never squeezed below its own text).
  2. *A long I1 wraps to the next line.* It used to be `white-space: pre` —
     a single I1 mask went past the right edge (scrollWidth up to
     ~18 000 px). Now `white-space: pre-wrap` + `overflow-wrap: anywhere`:
     spaceless base64 chains break at the field edge, and the raw form
     "<b 0x…>" additionally wraps at the spaces between bytes.
  3. *The config name is a clickable row.* The badge above the preview
     ("warp-awg31.conf") with a ✎ pencil opens an inline editor: only the
     base before ".conf" is editable — the extension is fixed, is not part
     of the field and is shown as a muted suffix. Enter/blur saves,
     Esc cancels; an empty name restores the automatic per-version name
     (warp-wg / warp-awg15 / warp-awg20 / warp-awg31). The name lives in
     the cfg.confName state field (the sanitizeConfName sanitizer strips
     Windows/Linux file metacharacters and line breaks, removes a trailing
     ".conf", caps at 80 chars) and is read by "Save as…", QR and QC
     exports. Keyboard accessible: role="button", Enter/Space open the
     editor.

- **i18n**: new keys tools.39–42 (the find-junk I1 library), i1gen.summary
  (the section row instead of the button), conf.rename.01–04 (RU/EN).
  versionCode 20902, the version in mock.js / neutralino.config.json /
  pkg-README is bumped to 2.9.2.

- **Tests**: 184, all green; check-i18n OK (234 static texts + 69 attrs,
  0 misses), gen-version --check OK.

- **Compatibility**: data formats did not change — scan command, reports,
  configs, account, history and backups untouched; the config name is stored
  inside the existing state key (the cfg.confName field), no new
  localStorage keys.
