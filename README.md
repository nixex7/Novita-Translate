# Novita Translate

Novita Translate is a browser extension project for YouTube. Google Chrome is the primary desktop target; Microsoft Edge (Chromium) is the next target, with a Firefox-specific adaptation where required.

## Project goals

- Maintain one shared codebase and feature set across supported browsers.
- Distribute separate packages: `Novita-Translate-Chrome.zip`, `Novita-Translate-Edge.zip`, and `Novita-Translate-Firefox.zip`.
- Prepare a compatible Android path, subject to each browser's extension support.
- Preserve existing functionality when adapting browser APIs.

## Current v1.6.18 feature baseline

- Search / Search Lyrics on Google.
- Independent lyric search that does not depend on YouTube caption tracks.
- Four manually selectable translation engines: MyMemory, Lingva Translate, Apertium, and LibreTranslate.
- Existing subtitle and timed-lyrics handling.
- OCR was intentionally removed and must not be reintroduced unless explicitly requested.
- The obsolete “Align original lyric” feature and its manual audio-capture controls must remain removed.

## Browser targets

| Browser | Target |
|---|---|
| Google Chrome | Primary desktop package |
| Microsoft Edge | Chromium-compatible desktop package |
| Mozilla Firefox | Dedicated adaptation where APIs or manifest differ |
| Android | Separate compatibility work; do not assume desktop Chrome extensions install on Chrome Android |

## Repository layout

- `docs/INSTALL.md` — desktop installation guide.
- `docs/COMPATIBILITY.md` — browser and Android compatibility plan.
- `docs/RELEASES.md` — release packaging checklist.

**Source-code status:** This repository currently contains project documentation only. The v1.6.18 extension source archive has not yet been imported, so browser ZIP packages and working builds are not published from this repository yet.

## Development principles

1. Treat the existing v1.6.18 code as the baseline once imported.
2. Do not remove or replace working lyric search, translation, subtitle, or synchronization paths during compatibility work.
3. Make browser-specific changes behind small compatibility layers where practical.
4. Validate each package separately before publishing a release.
