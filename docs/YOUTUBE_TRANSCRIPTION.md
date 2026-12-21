# YouTube Transcription

The independent **YouTube Transcription** button follows this flow:

**YouTube video → yt-dlp-host → Poissac9/ytdlp-api → OpenGrab → WaxTap adapter → Samplecut → Cloudflare Workers AI Whisper → Groq secondary transcription fallback (optional) → timestamped transcript → selected Novita translation engine.**

The audio extractors run sequentially in that exact priority order. A provider that is not configured or fails is recorded in `providersTried`, and the Worker proceeds to the next one. **Samplecut remains fifth**, as the final extractor fallback. Firecrawl is no longer part of the extraction chain.

Cloudflare Workers AI remains the primary transcriber. Groq is attempted only when Cloudflare transcription fails or returns no transcript, and only when the Worker secret `GROQ_API_KEY` is configured. Groq receives audio from the extractor chain; it does not download or extract YouTube audio.

## Required service configuration

The first four extractors are optional deployments. They are not public hosted services provided by this project:

| Priority | Extractor | Required Worker secrets |
|---:|---|---|
| 1 | yt-dlp-host | `YTDLP_HOST_URL`, `YTDLP_HOST_API_KEY` |
| 2 | Poissac9/ytdlp-api | `YTDLP_API_URL` (optional `YTDLP_API_KEY` if your deployment uses it) |
| 3 | OpenGrab | `OPENGRAB_URL`, `OPENGRAB_TOKEN` |
| 4 | WaxTap | `WAXTAP_API_URL` (optional `WAXTAP_API_KEY`) |
| 5 | Samplecut | optional `SAMPLECUT_API_KEY` |

WaxTap is a Go library/CLI rather than an HTTP service. This repository includes an authenticated Docker adapter at `backend/waxtap-api`; deploy it separately. The adapter accepts `POST /v1/audio` with `{"url":"...","format":"mp3"}` and responds with audio bytes. The Worker integration does not host that adapter automatically.

Set secrets with `wrangler secret put SECRET_NAME` from the Worker project directory, or add them in the Cloudflare dashboard. Never commit API keys or tokens.

The Poissac9/ytdlp-api repository says it is intended for educational/personal use only and warns against commercial use. WaxTap targets public videos; private, age-restricted, and login-gated videos are expected failures.

## Transcription and extension behavior

The original transcript is preserved alongside translated segments. This feature is separate from the regular subtitle translator and **Find lyrics independently**.

No email login, D1 database, custom credits, OCR, microphone, tab capture, or manual audio upload is required. Cloudflare setup needs a Worker with the Workers AI binding named `AI`.

## Deployed Worker

The current Worker endpoint is:

`https://novita-translate-whisper.xacknarog.workers.dev/v1/transcribe/youtube`

The Chrome, Edge, and Firefox background scripts use this Worker URL. The Worker accepts requests from browser-extension origins; opening the endpoint directly in a normal browser tab is expected to return an origin-rejection message.

A successful live end-to-end test is still required before this feature can be considered verified.
