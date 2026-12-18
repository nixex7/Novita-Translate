# Novita Translate

Novita Translate is a browser extension project for translating YouTube lyrics and subtitles. The project targets Google Chrome, Microsoft Edge (Chromium), and Mozilla Firefox.

## Latest published release

**Release:** [v1.8.3](https://github.com/nixex7/Novita-Translate/releases/tag/v1.8.3)

Download the browser packages from the GitHub release:

- [Google Chrome](https://github.com/nixex7/Novita-Translate/releases/download/v1.8.3/Novita-Translate-Chrome-v1.8.3.zip)
- [Microsoft Edge](https://github.com/nixex7/Novita-Translate/releases/download/v1.8.3/Novita-Translate-Edge-v1.8.3.zip)
- [Mozilla Firefox](https://github.com/nixex7/Novita-Translate/releases/download/v1.8.3/Novita-Translate-Firefox-v1.8.3.zip)

The release is published, but its source code has not yet been added to this repository. The downloadable archives are release assets; their contents should be checked against the current source before treating them as verified builds of the latest translator configuration.

## Translation engines

The selected engine lineup for the project is:

1. **MyMemory** — primary and default translation provider; intended to work without a user-supplied API key.
2. **Google Translate** — general-purpose alternative.
3. **Mozhi** — additional alternative, using a public instance where available.

Public translation services can change availability, impose limits, or become temporarily unreachable. Mozhi availability depends on the public instance being used; do not assume every instance is online or offers identical service.

The following previously considered providers are not part of the selected translation lineup: Tencent TranSmart, Yandex, DeepSeek, Groq, OpenRouter, Apertium, Lingva Translate, and LibreTranslate. Gemini is not a translation engine in this project; it is reserved for optional intelligent lyric search, described below.

## Lyric search sources

Lyric search is separate from lyric translation. Keep all existing lyric-search sources and make the following additions without replacing or disabling the current providers:

- **LyricFind** — an additional lyric-search source: [lyrics.lyricfind.com](https://lyrics.lyricfind.com/). Any integration must respect LyricFind's access requirements, licensing, and service terms.
- **Gemini (Google AI)** — an optional intelligent-search assistant for finding lyrics. It is a search feature, not a translation provider. Depending on the integration, users may need to supply their own Google AI API key; it should remain optional and must not block the other lyric-search sources.

The intended separation is:

| Feature | Providers |
|---|---|
| Lyric search | All existing sources, plus LyricFind |
| Intelligent lyric search | Optional Gemini / Google AI |
| Lyric translation | MyMemory (default), Google Translate, and Mozhi |

Adding either source must not remove existing search options or change the default translation engine.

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

**Source-code status:** This repository currently contains project documentation and release-package files, but not the complete extension source. The source should be added in a clearly versioned directory (for example, `source/v1.8.3/`) before the repository is presented as a complete, reproducible source distribution.

## Development and release checklist

1. Preserve the existing extension functionality before changing translation providers.
2. Use MyMemory as the default provider, with Google Translate and Mozhi as alternatives.
3. Test each provider against its actual service endpoint; do not describe a provider as working based only on syntax checks.
4. Validate Chrome, Edge, and Firefox packages separately.
5. Confirm that the release archives match the source being published.
6. Include the versioned source alongside future releases so users can inspect, build, and contribute to the project.
