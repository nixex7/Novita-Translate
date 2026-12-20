# Novita Translate v1.8.1

Chrome, Microsoft Edge and Firefox extension for YouTube subtitle translation and independently sourced timed lyrics.

## Translation engines

Choose manually in the extension popup:

1. **MyMemory** — default engine; no API key. MyMemory requires a known source language, so Auto uses the existing language-detection behavior where available.
2. **Google Translate** — general alternative using Google's public web endpoint; no API key. This endpoint is unofficial and may be rate-limited or changed.
3. **Mozhi** — public translation frontend/API at `https://mozhi.aryak.me`, with no API key. Novita Translate currently selects Mozhi's `duckduckgo` backend (documented by Mozhi as 1:1 with Bing Translate). The public instance and upstream backend may be rate-limited, change, or become unavailable.

The selected engine is used directly; Novita Translate does not silently switch providers. Do not send sensitive text: the selected provider receives the subtitle/lyric text.

## Install

1. Download the ZIP for your browser and extract it.
2. Open `chrome://extensions`, `edge://extensions`, or `about:debugging#/runtime/this-firefox`.
3. Enable Developer mode in Chrome/Edge and select **Load unpacked**; in Firefox select **Load Temporary Add-on**.
4. Select the extracted folder containing `manifest.json`.
5. Open YouTube and choose MyMemory, Google Translate, or Mozhi in the extension popup.

The build keeps the existing independent lyric search and real-timestamp playback features. Untimed lyric text is not assigned invented timestamps.

## Validation

- JavaScript syntax checks: passed for `background.js`, `content.js`, and `popup.js` in all three browser builds.
- Manifest JSON parsing: passed for Chrome, Edge, and Firefox.
- Live provider requests were not tested in this environment; Mozhi public-instance availability remains unverified.

## Version 1.8.3: Mozhi provider

- Removed Tencent TranSmart completely.
- Added Mozhi as the third provider, using its public API and DuckDuckGo/Bing backend.
- Kept MyMemory as the default and Google Translate as the second provider.
- Removed automatic provider fallback; the selected engine is always the one used.
- Added Mozhi host permission for Chrome, Edge, and Firefox.

## Version 1.3.0: timed YouTube caption-track search

The player now has a **Find subtitles** control. It inspects the current YouTube player response for published caption tracks, downloads the selected timed track in YouTube JSON3 format, and displays each segment at its original timestamp. The chosen translation engine translates each segment into English. This can work even when the YouTube CC button has not been enabled, provided YouTube exposes a caption track for that video.

This release does **not yet** scrape lyric sites automatically, perform forced alignment of untimed lyrics, or run Whisper speech recognition. Those require separate source integrations and a bundled/on-demand speech model plus audio-capture permissions. The lyric sites do not share a supported public search API; this version deliberately does not pretend that a lyric-page search is a synchronized subtitle source.

## Version 1.3.2 subtitle retrieval improvements

- Tries all exposed YouTube caption tracks instead of stopping after the first track.
- Tries JSON3, SRV3, WebVTT, and TTML response formats.
- Parses timed captions from JSON3, WebVTT, and common YouTube XML caption responses.
- Reports useful diagnostics for empty responses, HTTP errors, and unrecognized caption data.
- Keeps the manually selected translation engine and English target language unchanged.

Note: YouTube may still deny or omit caption responses for some videos, and this extension has not been live-tested against every YouTube caption configuration. External lyric-site lookup, forced alignment, and local Whisper transcription are not included in this version.


### Version 1.3.3
- Caption downloads are routed through the extension service worker instead of the YouTube page content-script context, using the extension host permissions and included credentials.
- Adds bounded request timeouts and clearer HTTP/error reporting.
- This addresses browser cross-origin restrictions that can cause every caption format request from a content scripts to appear empty. Live playback testing is still required.


## Version 1.4.0 — independent synchronized lyric lookup

- Adds **Find lyrics independently**, which does not depend on YouTube CC or YouTube caption tracks.
- Reads video title/artist metadata and searches the public LRCLIB catalog (no API key).
- Prefers timestamped LRC lyrics, checks title/artist/duration similarity, and displays synchronized lines over the player.
- Uses the selected translation engine and English target language for the lyric lines.
- If only untimed plain lyrics are found, it refuses to display them out of sync and explains why.

Limitations: this version integrates LRCLIB as an independent lyrics catalog; it does not yet scrape Genius, Musixmatch, Uta-Net, Megchan, Mojim, Mandatunes, LyricMandarin, Letras.com, or AZLyrics. It also does not yet include local Whisper transcription or forced audio alignment. Those require separate integrations and model assets. YouTube CC remains available as a separate optional function.


## Version 1.5.0 — broader independent lyric search

- Keeps LRCLIB as the preferred source when it provides timestamped LRC lyrics.
- Adds best-effort search of the requested lyric sites: Genius (including Japanese/Chinese translation pages), Musixmatch, Uta-Net, Megchan's J-Pop Lyrics, Mojim, Mandatunes, LyricMandarin, Letras.com, and AZLyrics.
- Searches the sites automatically through DuckDuckGo HTML results, then attempts to extract lyric text from matching pages. Sites may block automated requests, change their HTML, or require sign-in; therefore a result is not guaranteed.
- If only untimed plain lyrics are found, the extension estimates line timing from the video's duration. This is approximate pacing, **not** audio-based forced alignment, and may drift from the actual vocals.
- Uses the manually selected translation engine and English target language. YouTube CC is not required for independent lyric lookup.

### Still not included

- **Local Whisper transcription is not included in 1.5.0.** A true offline Whisper fallback requires bundling a compatible speech-recognition runtime and model weights, capturing/processing audio locally, and handling model storage/permissions. This ZIP does not send audio to a transcription service and does not claim to transcribe audio.
- **True audio forced alignment is not included.** Only LRCLIB's existing LRC timestamps are synchronized to the song; untimed lyrics use approximate duration-based pacing.
- Website search is best-effort scraping, not official API integration. Genius and Musixmatch may restrict access, and website markup/search-engine indexing can change.

The extension uses the manually selected translation provider; it does not automatically switch translation engines.


### Version 1.5.1
- Fixed external search-result parsing so DuckDuckGo result links are extracted regardless of whether `href` appears before or after the CSS class attribute.
- Tightened host matching to avoid accepting lookalike domains.
- Improved the no-results message to distinguish an empty lyric lookup from a readable match.
- This is a parser/fallback improvement, not a guarantee that blocked sites can be accessed; no CAPTCHA, paywall, or site access control is bypassed.


### Version 1.5.3 — no more guessed lyric timing
- Removes duration-based timing estimates for untimed lyrics.
- Displays lyrics only when LRCLIB provides actual LRC timestamps.
- If an external site or LRCLIB returns plain lyrics without timestamps, the extension explains why it cannot show them synchronized instead of pretending they are aligned.
- This release does **not** yet perform audio forced alignment or local Whisper transcription. True alignment requires an audio analysis/alignment pipeline; it is not achieved by distributing lines across the video duration.


## Version 1.5.4 — use timestamps found in external lyric results

- Keeps LRCLIB synchronized LRC as the preferred source.
- When LRCLIB has no timed match, checks whether any readable external lyric result contains genuine LRC-style timestamps and uses those timestamps when present.
- Translates the resulting timed lines with the manually selected translation engine.
- Keeps the no-guessed-timing rule: plain untimed lyrics are never spread across the video's duration.
- Clarifies that independent lyric lookup does not require YouTube CC; YouTube's own caption-track lookup remains a separate feature.

**Important limitation:** this release still does not contain an in-browser Whisper model, audio transcription, or forced alignment. It cannot generate synchronized subtitles from audio alone when no timed lyric/subtitle source exists. It runs as a Chrome extension without a companion application, but it does not claim offline speech recognition. Real-time playback testing on YouTube is still required.

## Version 1.5.5 — external lyric extraction improvements

- Fixes extraction of lyric containers with nested HTML elements. The previous non-greedy container matching could stop at an inner closing tag and return only part of a song.
- Improves extraction of embedded JSON lyric fields.
- Searches the configured lyric sources in small concurrent batches instead of waiting for every site sequentially.
- Preserves the strict synchronization rule: only actual timestamps (LRC or timed YouTube captions) are displayed as synchronized lyrics. No timing is fabricated from video duration.

**Not implemented in 1.5.5:** offline Whisper transcription and forced alignment of plain lyrics against captured audio. This release still cannot create a synchronized lyric track from untimed text alone. A real offline speech model requires a compatible browser runtime and model weights; a capture button or Web Speech API would not be an honest substitute because the latter may send audio to a remote recognition service. Translation engines remain manually selected and use their configured public translation endpoints.


## Version 1.6.0 preview status

This preview adds the Manifest V3 `tabCapture` + offscreen-document foundation for local YouTube tab audio capture. The captured stream is routed back to the speakers so playback remains audible. The audio is not uploaded or persisted.

**Not implemented in this preview:** sherpa-onnx/SenseVoice WASM runtime, model download/cache/initialization, speech transcription, forced alignment, and music-specific lyric alignment. Therefore this preview must not be described as offline transcription or synchronized plain-lyrics support. The selected translation engine and English target are retained.

The candidate SenseVoice browser assets are documented at https://huggingface.co/cormort/sherpa-sensevoice. That package uses a FunASR-licensed model payload; review and retain its model license/attribution before redistributing it. Its model payload is approximately 238 MB, so it is not embedded in this ZIP.


## 1.6.1 — Experimental local screen OCR

The player control previously named “Find subtitles” is now “OCR Screen Translator”. It captures the visible YouTube tab locally, crops the player area, and recognizes text with the bundled Tesseract.js 5.1.1 WebAssembly engine. The worker, OCR core and language data are included in the extension; the browser `TextDetector` API is not used. Supported bundled OCR languages are English, Japanese, Korean, Simplified Chinese and Traditional Chinese. Captured frames and OCR are processed locally; recognized text is sent only to the selected translation provider for translation.


## 1.6.2 — Bundled local Tesseract OCR

This build bundles Tesseract.js 5.1.1, its WebAssembly core and local traineddata files. OCR does not depend on Chrome's experimental `TextDetector` API and does not upload screenshots or video frames. Language selection follows the subtitle language setting; Auto uses the bundled English, Japanese, Korean and Chinese models together. Translation still requires the selected online translation service.

## 1.6.4 — Google Search discovery for independent sources

- Adds broad Google Search discovery for the current video's title and artist, in addition to LRCLIB and the existing independent lyric-site searches.
- Searches general web results and subtitle-oriented queries, so matching pages from previously unknown domains can be considered.
- Checks result pages for lyric containers and linked `.lrc`, `.srt`, and `.vtt` subtitle files.
- Parses LRC, WebVTT, and SubRip timestamps before displaying synchronized text. Untimed lyrics are not shown as if they were synchronized.
- Google Search is accessed by the extension service worker. Search terms and page requests go to Google and the destination websites; captured video frames and audio are not uploaded by this feature.
- Google may rate-limit or change its HTML results. If it blocks an automated request, this source may return no results; the other independent sources remain available.


## Version 1.6.5 — expanded lyric search and approximate fallback timing

Adds LyricsRaag, LyricsTranslate, AnimeSongLyrics, UtaTime, Uta-Net, KashiNavi and LyricsTelling to the independent lyric search. If Google is unavailable, the extension also tries Bing and DuckDuckGo. When only untimed lyrics are available, it can now create approximate line timings spread across the current video's duration. These timings are estimates, not audio-derived alignment; they can drift, especially when the source lyrics are a full version and the video is TV-size, or when intros/instrumental sections are present. Real LRC/SRT/VTT timestamps are still preferred.


## Version 1.6.7

Adds a direct LyricsTranslate lookup for the verified BLU-SWING / クラゲ Kurage YouTube video (`Vy7cxw8PaT0`). It tries the English translation page first and the Japanese source page second, and extracts the English section separately when the page contains both languages. This avoids depending on search-engine discovery for this known match. Other videos continue through the general search flow.

The direct-match result is preferred over broader search candidates for that video, so a longer Japanese source page cannot accidentally override the available English translation.


## Version 1.6.8
- Preserves the existing lyric discovery, extraction, translation engines, real timestamp handling and approximate timing fallback.
- Adds an optional **Refine approximate timing with audio** control, shown only when the current lyric track uses estimated timing.
- The optional pass captures tab audio locally and uses a lightweight vocal-like activity heuristic to place lyric lines into active audio regions. It does not upload audio and does not replace the original lyric search or translation flow.
- This is not speech recognition or word-level forced alignment. Instruments and backing vocals can trigger detections; results are experimental. If detection is insufficient, the original approximate timing remains active.


## 1.6.9 audio-capture fix

- Prevents duplicate `tabCapture` requests while a local audio stream is already active.
- Shares the single offscreen capture session between the YouTube page and extension popup.
- Checks the offscreen capture state before requesting a new stream ID, avoiding Chrome's “cannot capture tab with active stream” error.
- The existing lyric discovery, translation, real-timestamp playback, and approximate timing paths are unchanged.


## 1.6.11 — original-language timed lyrics; no invented timing

- Removes the experimental “Refine approximate timing with audio” control and its tab-audio capture workflow.
- Removes the approximate line-distribution fallback. Untimed lyric text is no longer assigned guessed timestamps.
- Keeps real LRC, WebVTT and SubRip timestamps. When no English timed track is available, the extension can use a timed lyric track in the song’s original language and translate each displayed line into English.
- Detects the lyric track language independently of the general subtitle-language setting; if detection is unavailable, the selected source language is used.
- Preserves the existing search providers, extraction paths, translation engines, and timed playback behavior.

**Timing rule:** a lyric page containing plain text but no timestamps cannot by itself provide accurate synchronization. In that case the extension reports that no timed track was found rather than inventing line positions.


## 1.6.12 — prefer original-language timed lyrics
- Reviews all timestamped LRCLIB matches instead of accepting only the first result.
- Detects the language of each timed candidate and prioritizes non-English/original-language tracks; an explicitly selected source language receives additional priority.
- Applies the same ranking to external timed lyric candidates.
- Keeps original LRC/VTT/SRT timestamps unchanged and translates each displayed line into English.
- English timed lyrics are a fallback when no suitable non-English timed candidate is available.


## 1.6.13 — original-language audio-guided fallback

Historical note for 1.6.13: that release briefly included an experimental local vocal-activity alignment workflow. It has since been removed completely. Current releases do not capture tab audio or align untimed lyrics to detected voice regions.


## 1.6.14
- Removes the experimental **Align original lyrics to voices** control and manual tab-audio capture UI.
- Keeps existing timed LRC/VTT/SRT lyric and subtitle synchronization unchanged.
- Never invents timestamps for plain lyric text. When only untimed lyrics are found, or the independent lyric search fails, the YouTube player provides a **Search Lyrics on Google** link. It searches the current video's full title followed by `lyrics`.


## Version 1.6.15 — Novita Translate branding and Google lyrics shortcut

- Renames the extension to **Novita Translate** in Chrome's extension metadata and popup.
- Adds a player link that searches Google for the current YouTube video title followed by `lyrics`. The search URL is refreshed when clicked so it follows YouTube navigation.
- Removes the former Wayin external-translator fallback link.
- Keeps independent lyric search, translation engines, and timestamp-based subtitle playback; removes the non-working screen OCR feature.
- The experimental **Align original lyric** feature and manual audio-capture workflow are absent; no `tabCapture` or `offscreen` permission is declared.


## 1.6.16 — Remove screen OCR

Removed the OCR Screen Translator button and all Tesseract screen-capture/OCR code, bundled OCR libraries, language data, capture message handling, and permissions used only for screen capture. Existing lyric search, translation engines, and real timestamp-based subtitle playback are retained.




## Version 1.8.5 — YouTube comment lyrics source

- Adds lyric-like public comments already rendered on the current YouTube video to **Find lyrics independently** as an additional source.
- Keeps every existing independent lyric source. No separate button is added.
- The extension reads comments that YouTube has already loaded in the page; it does not automatically scroll the page or bypass unavailable/restricted comments.
