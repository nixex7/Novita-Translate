# Novita Translate

Novita Translate is a browser extension for translating YouTube subtitles and lyrics, finding lyrics independently, and creating timestamped transcripts from YouTube videos. The project provides packages for Google Chrome, Microsoft Edge (Chromium), and Mozilla Firefox.

## Version status

- **Latest published release:** [v1.8.7](https://github.com/nixex7/Novita-Translate/releases/tag/v1.8.7)
- **Release packages:** Chrome, Edge, and Firefox.
- **Source code and development:** See the [GitHub repository](https://github.com/nixex7/Novita-Translate).

## Main features

### YouTube subtitles and translation

- Translate available YouTube caption tracks into the selected target language.
- Keep the original caption text available alongside the translation.
- Select the translation engine in Novita settings.
- Preserve existing subtitle and timed-lyrics behavior when adding features.

### Find lyrics independently

- Search for lyrics independently of YouTube caption tracks.
- Keep lyric discovery separate from the translation-engine selector.
- Preserve artist-aware matching and timestamped lyric results.
- When the YouTube description contains explicit lyric timestamps, use those timestamps as provided. Do not invent synchronization times for untimed text.

### YouTube Transcription with Whisper

The **YouTube Transcription** button provides a separate transcription workflow:

1. Open a YouTube video and select **YouTube Transcription**.
2. Novita first attempts to obtain the video's audio through Samplecut. Samplecut does not require the user to supply an API key.
3. If the primary extraction route fails, the configured optional Firecrawl fallback can be used.
4. The audio is sent to the Novita Cloudflare Worker, which uses Cloudflare Workers AI with `@cf/openai/whisper-large-v3-turbo`.
5. Whisper returns the transcript and timestamped segments when available.
6. Novita detects the source language and translates the segments using the currently selected translation engine.
7. The original transcript and translated segments remain available in the video transcription panel.

This workflow is separate from ordinary subtitle translation and **Find lyrics independently**. It does not require a user login, email verification, credits, a database, microphone capture, or manual audio upload.

The transcription service is configured for the project deployment at:

`https://novita-translate-whisper.xacknarog.workers.dev`

The Cloudflare Worker requires its Workers AI binding named `AI`. Firecrawl is optional and only needs a `FIRECRAWL_API_KEY` secret when that fallback is enabled. Do not put private API keys in the extension source or README.

### Compact video controls

The YouTube video overlay provides four main actions:

- **Start translation**
- **Find lyrics independently**
- **Search Lyrics on Google**
- **YouTube Transcription**

A compact **🎵︎ music-note control** collapses or restores the four main action buttons, reducing the overlay over the video. The note is intentionally larger for easier access and changes color every 30 seconds, cycling through several colors. The toggle remains a symbol-only control rather than displaying a text label.

The compact control respects the system's reduced-motion preference.

## Translation engines

The selected translation-engine lineup is:

1. **MyMemory** — primary and default provider; intended to work without a user-supplied API key.
2. **Google Translate** — general-purpose alternative.
3. **Mozhi** — additional alternative, using a public instance where available.

Public translation services can change availability, impose limits, or become temporarily unreachable. Mozhi availability depends on the public instance being used; do not assume every instance is online or offers identical service.

The following previously considered providers are not part of the selected translation lineup: Tencent TranSmart, Yandex, DeepSeek, Groq, Gemini, OpenRouter, Apertium, Lingva Translate, and LibreTranslate. Gemini, where configured as an optional lyric-discovery source, is not a translation engine.

## Browser support

| Browser | Package / target |
|---|---|
| Google Chrome | Chrome desktop extension |
| Microsoft Edge | Chromium-compatible Edge extension |
| Mozilla Firefox | Firefox-specific package and compatibility adjustments |
| Android | Compatibility is browser-dependent; do not assume desktop Chrome extensions install on Chrome for Android |

Keep the supported browser packages aligned in features wherever browser APIs allow. Browser-specific differences should be handled with small compatibility layers where practical.

## Installation

1. Open the [v1.8.7 GitHub Release](https://github.com/nixex7/Novita-Translate/releases/tag/v1.8.7).
2. Download the ZIP package for your browser:
   - [Chrome package](https://github.com/nixex7/Novita-Translate/releases/download/v1.8.7/Novita-Translate-Chrome-v1.8.7-whisper.zip)
   - [Edge package](https://github.com/nixex7/Novita-Translate/releases/download/v1.8.7/Novita-Translate-Edge-v1.8.7-whisper.zip)
   - [Firefox package](https://github.com/nixex7/Novita-Translate/releases/download/v1.8.7/Novita-Translate-Firefox-v1.8.7-whisper.zip)
3. Extract the ZIP file into a folder.
4. Open your browser's extension management page.
5. Enable developer mode if required.
6. Load the extracted extension folder using the browser's unpacked-extension option.

For detailed instructions, see [docs/INSTALL.md](docs/INSTALL.md).

## Project functionality and preservation rules

- Preserve existing lyric search and translation behavior when making changes.
- Keep **Find lyrics independently** separate from YouTube caption-track discovery and from the translation-engine selector.
- Keep YouTube Transcription as a separate action.
- Preserve timestamps returned by Whisper or explicitly present in source lyrics; never fabricate timestamps.
- LRCLIB matching must account for the actual video artist and recognized artist aliases rather than relying on a title-only match.
- OCR was intentionally removed and must not be reintroduced unless explicitly requested.
- The obsolete **Align original lyric** feature and its manual audio-capture controls must remain removed.
- Do not add microphone capture or manual audio-upload routes.
- Do not remove working features as part of provider, transcription, or browser-compatibility updates.

## Development and release checklist

1. Preserve existing extension functionality before changing translation providers.
2. Use MyMemory as the default provider, with Google Translate and Mozhi as alternatives.
3. Confirm the four main video actions are available and the 🎵︎ control collapses/restores them.
4. Verify the music-note color changes on its 30-second cycle and remains usable with reduced-motion settings.
5. Confirm the Whisper panel remains accessible when the four main controls are hidden.
6. Test transcription against real YouTube videos and confirm both original and translated segment text.
7. Test each translation provider against its actual service endpoint; do not describe a provider as working based only on syntax checks.
8. Validate Chrome, Edge, and Firefox packages separately.
9. Test LRCLIB against same-title songs by different artists, including Japanese artist/title metadata and recognized aliases.
10. Test description-based lyric extraction with timestamped and untimed examples; never invent timestamps.
11. Confirm release archives match the source being published.

## Documentation

- [Installation guide](docs/INSTALL.md)
- [Browser compatibility](docs/COMPATIBILITY.md)
- [Release packaging checklist](docs/RELEASES.md)
