# Novita Translate

Novita Translate is a browser extension project for translating YouTube lyrics and subtitles. The project targets Google Chrome, Microsoft Edge (Chromium), and Mozilla Firefox.

## Current version

**Latest published release: [v1.8.6](https://github.com/nixex7/Novita-Translate/releases/tag/v1.8.6)**

The published v1.8.6 release includes corrected browser packages for Chrome, Edge, and Firefox. The packages include the following lyric-search fixes:

- **LRCLIB artist matching:** compares candidates against the video artist and recognized artist aliases, including alternate/parenthetical names and channel-derived names. This is intended to prevent a same-title result by an unrelated artist from being selected.
- **Timestamped lyrics in YouTube descriptions:** **Find lyrics independently** checks the current video's description for lyric lines with explicit timestamps and preserves those timestamps when displaying synchronized lyrics.
- **Real timestamps only:** the description parser uses timestamps actually present in the text; it does not invent synchronization times for untimed lyrics.

These changes are limited to independent lyric discovery and LRCLIB candidate selection. They do not add translation engines or change the translation-provider lineup.

### Downloads — published v1.8.6

- [Google Chrome — corrected v1.8.6](https://github.com/nixex7/Novita-Translate/releases/download/v1.8.6/Novita-Translate-Chrome-v1.8.6-corrected.1.zip)
- [Microsoft Edge — corrected v1.8.6](https://github.com/nixex7/Novita-Translate/releases/download/v1.8.6/Novita-Translate-Edge-v1.8.6-corrected.zip)
- [Mozilla Firefox — corrected v1.8.6](https://github.com/nixex7/Novita-Translate/releases/download/v1.8.6/Novita-Translate-Firefox-v1.8.6-corrected.zip)

## Previous release

[Novita Translate v1.8.5](https://github.com/nixex7/Novita-Translate/releases/tag/v1.8.5)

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
- Keep **Find lyrics independently** separate from YouTube caption-track discovery.
- When explicit timestamped lyrics are present in the YouTube video description, preserve those timestamps; do not fabricate timing for plain, untimed text.
- LRCLIB matches must account for the actual video artist and recognized artist aliases rather than relying on a title-only match.
- OCR was intentionally removed and must not be reintroduced unless explicitly requested.
- The obsolete “Align original lyric” feature and its manual audio-capture controls must remain removed.
- Do not remove working features as part of provider or browser-compatibility updates.

## Repository layout

- `docs/INSTALL.md` — desktop installation instructions.
- `docs/COMPATIBILITY.md` — browser and Android compatibility notes.
- `docs/RELEASES.md` — release packaging checklist.

**Source-code status:** The repository's default branch currently contains project documentation and release-package files rather than the complete extension source tree. The corrected v1.8.6 browser packages are attached to the published GitHub release. The source archive is also available from the release page when provided as an asset.

## Development and release checklist

1. Preserve the existing extension functionality before changing translation providers.
2. Use MyMemory as the default provider, with Google Translate and Mozhi as alternatives.
3. Test each provider against its actual service endpoint; do not describe a provider as working based only on syntax checks.
4. Validate Chrome, Edge, and Firefox packages separately.
5. Test LRCLIB against same-title songs by different artists, including Japanese artist/title metadata and recognized aliases.
6. Test description-based lyric extraction with timestamped and untimed examples; never invent timestamps.
7. Confirm that the release archives match the source being published.
8. Include the versioned source alongside future releases so users can inspect, build, and contribute to the project.
