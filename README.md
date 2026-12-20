# Novita Translate

Novita Translate is a browser extension for translating YouTube subtitles and lyrics, finding lyrics independently, and creating timestamped transcripts from YouTube videos. The project provides packages for Google Chrome, Microsoft Edge (Chromium), and Mozilla Firefox.

## Version status

- **Latest published release:** [v1.8.6](https://github.com/nixex7/Novita-Translate/releases/tag/v1.8.6)
- **Current development build:** v1.8.7 (Whisper transcription updates on the `feature/youtube-transcription-whisper` branch).

The v1.8.7 development packages are built by the GitHub Actions workflow and should not be considered a published GitHub Release unless they are separately published on the Releases page.

## Main features

### YouTube subtitles and translation

- Translate available YouTube caption tracks into English.
- Keep the original caption text available alongside the translation.
- Select the translation engine in Novita settings.
- Preserve existing subtitle and timed-lyrics behavior when adding features.

### Find lyrics independently

- Search for lyrics independently of YouTube caption tracks.
- Keep lyric discovery separate from the translation-engine selector.
- Preserve artist-aware matching and timestamped lyric results.
- When the YouTube description contains explicit lyric timestamps, use those timestamps as provided. Do not invent synchronization times for untimed text.

### YouTube Transcription with Whisper (v1.8.7 development)

The **YouTube Transcription** button provides a separate transcription workflow:

1. Open a YouTube video and select **YouTube Transcription**.
2. Novita first attempts to obtain the video's audio through Samplecut. Samplecut does not require the user to supply an API key.
3. If the primary extraction route fails, the configured optional Firecrawl fallback can be used.
4. The audio is sent to the Novita Cloudflare Worker, which uses Cloudflare Workers AI with `@cf/openai/whisper-large-v3-turbo`.
5. Whisper returns the transcript and timestamped segments when available.
6. Novita detects the source language and translates the segments into English using the currently selected translation engine.
7. The original transcript and translated segments remain available in the video transcription panel.

This workflow is separate from ordinary subtitle translation and **Find lyrics independently**. It does not require a user login, email verification, credits, a database, microphone capture, or manual audio upload.

The transcription service is configured for the project deployment at:

`https://novita-translate-whisper.xacknarog.workers.dev`

The Cloudflare Worker requires its Workers AI binding named `AI`. Firecrawl is optional and only needs a `FIRECRAWL_API_KEY` secret when that fallback is enabled. Do not put private API keys in the extension source or README.

### Compact video controls

The video overlay includes four main actions:

- **Start translation**
- **Find lyrics independently**
- **Search Lyrics on Google**
- **YouTube Transcription**

Use **Hide buttons** to collapse these four controls and reduce the overlay over the video. The compact **Show buttons** control restores them. The Whisper transcription panel remains in the video overlay and can still be used when the four main buttons are hidden.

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

1. Download the ZIP package for your browser from the [GitHub Releases page](https://github.com/nixex7/Novita-Translate/releases).
2. Extract the ZIP file into a folder.
3. Open your browser's extension management page.
4. Enable developer mode if required.
5. Load the extracted extension folder using the browser's unpacked-extension option.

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
3. Keep the four video actions available and verify that **Hide buttons / Show buttons** only collapses or restores those controls.
4. Confirm the Whisper panel remains accessible when the four main controls are hidden.
5. Test transcription against real YouTube videos and confirm both original and translated segment text.
6. Test each translation provider against its actual service endpoint; do not describe a provider as working based only on syntax checks.
7. Validate Chrome, Edge, and Firefox packages separately.
8. Test LRCLIB against same-title songs by different artists, including Japanese artist/title metadata and recognized aliases.
9. Test description-based lyric extraction with timestamped and untimed examples; never invent timestamps.
10. Confirm release archives match the source being published.

## Documentation

- [Installation guide](docs/INSTALL.md)
- [Browser compatibility](docs/COMPATIBILITY.md)
- [Release packaging checklist](docs/RELEASES.md)
