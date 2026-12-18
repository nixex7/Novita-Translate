# Novita Translate

Novita Translate is a browser extension project for translating YouTube lyrics and subtitles. The project targets Google Chrome, Microsoft Edge (Chromium), and Mozilla Firefox.

## Current working version

**Version:** v1.8.6 — focused LRCLIB artist-match correction prepared for Chrome, Edge, and Firefox.

This update is intended to prevent LRCLIB from selecting a different song that shares the same title but belongs to another artist. It does not change the translation engines, other lyric providers, buttons, or interface.

**Publication status:** v1.8.6 is prepared as a fix package but has not yet been published as a GitHub release.

## Latest published release

**Release:** [v1.8.5](https://github.com/nixex7/Novita-Translate/releases/tag/v1.8.5)

Download the published browser packages from the GitHub release:

- [Google Chrome](https://github.com/nixex7/Novita-Translate/releases/download/v1.8.5/Novita-Translate-Chrome-v1.8.5.zip)
- [Microsoft Edge](https://github.com/nixex7/Novita-Translate/releases/download/v1.8.5/Novita-Translate-Edge-v1.8.5.zip)
- [Mozilla Firefox](https://github.com/nixex7/Novita-Translate/releases/download/v1.8.5/Novita-Translate-Firefox-v1.8.5.zip)

## Translation engines

The selected engine lineup for the project is:

1. **MyMemory** — primary and default translation provider; intended to work without a user-supplied API key.
2. **Google Translate** — general-purpose alternative.
3. **Mozhi** — additional alternative, using a public instance where available.

Public translation services can change availability, impose limits, or become temporarily unreachable. Mozhi availability depends on the public instance being used; do not assume every instance is online or offers identical service.

The following previously considered providers are not part of the selected lineup: Tencent TranSmart, Yandex, DeepSeek, Groq, Gemini, OpenRouter, Apertium, Lingva Translate, and LibreTranslate.

## Browser support

| Browser | Package / target |
|---|---|
| Google Chrome | Chrome desktop extension |
| Microsoft Edge | Chromium-compatible Edge extension |
| Mozilla Firefox | Firefox-specific package and compatibility adjustments |
| Android | Compatibility is browser-dependent; do not assume desktop Chrome extensions install on Chrome for Android |

Keep the supported browser packages aligned in features wherever browser APIs allow. Browser-specific differences should be handled with small compatibility layers where practical.

## Project functionality and preservation rules

- Preserve existing lyric search and translation behavior when making changes.
- Keep subtitle and timed-lyrics handling intact.
- Keep lyric search independent of YouTube caption tracks where supported by the existing implementation.
- OCR was intentionally removed and must not be reintroduced unless explicitly requested.
- The obsolete “Align original lyric” feature and its manual audio-capture controls must remain removed.
- Do not remove working features as part of provider or browser-compatibility updates.

## Repository layout

- `docs/INSTALL.md` — desktop installation instructions.
- `docs/COMPATIBILITY.md` — browser and Android compatibility notes.
- `docs/RELEASES.md` — release packaging checklist.

**Source-code status:** This repository currently contains project documentation and release-package files, but not the complete extension source. The source should be added in a clearly versioned directory (for example, `source/v1.8.5/`) before the repository is presented as a complete, reproducible source distribution.

## Development and release checklist

1. Preserve the existing extension functionality before changing translation providers.
2. Use MyMemory as the default provider, with Google Translate and Mozhi as alternatives.
3. Test each provider against its actual service endpoint; do not describe a provider as working based only on syntax checks.
4. Validate Chrome, Edge, and Firefox packages separately.
5. Confirm that the release archives match the source being published.
6. Include the versioned source alongside future releases so users can inspect, build, and contribute to the project.
