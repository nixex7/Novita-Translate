# Novita Translate — YouTube Whisper Worker

This is a separate backend for the **YouTube Transcription** button.

## What it does

Audio extraction uses this ordered fallback chain:

1. **yt-dlp-host** — primary; self-hosted HTTP API.
2. **ytdlp-api** (Poissac9) — second; self-hosted HTTP API.
3. **OpenGrab** — third; self-hosted HTTP API.
4. **WaxTap** — fourth; requires a small HTTP adapter around the WaxTap Go library.
5. **Samplecut** — fifth and final fallback; existing integration retained.

The Worker continues to use Cloudflare Workers AI Whisper as the primary transcriber. If Cloudflare transcription fails or returns no text, it tries Groq `whisper-large-v3` as a secondary transcription provider when `GROQ_API_KEY` is configured.

Groq is a **transcription fallback**, not an audio extractor. The browser extension translates the returned timestamped transcript with the selected engine: MyMemory, Google Translate, or Mozhi.

This feature is independent of normal subtitle translation and **Find lyrics independently**. It does not use email login, a custom account system, a D1 database, custom credits, OCR, microphone access, tab capture, or manual audio uploads.

## Extractor service configuration

The first four providers are optional until you deploy them. The WaxTap adapter source and Dockerfile are included in this repository at `backend/waxtap-api`. The Worker attempts them in the order above and continues when a provider is unconfigured or unavailable. Samplecut is still attempted last.

Set these as Worker secrets (do not commit credentials):

| Secret | Purpose |
|---|---|
| `YTDLP_HOST_URL` | HTTPS base URL for your yt-dlp-host deployment |
| `YTDLP_HOST_API_KEY` | API key with `get_audio` permission |
| `YTDLP_API_URL` | HTTPS base URL for your Poissac9/ytdlp-api deployment |
| `YTDLP_API_KEY` | Optional bearer token if your ytdlp-api fork adds authentication |
| `OPENGRAB_URL` | HTTPS base URL for your OpenGrab deployment |
| `OPENGRAB_TOKEN` | OpenGrab bearer token |
| `WAXTAP_API_URL` | HTTPS base URL for the WaxTap HTTP adapter described below |
| `WAXTAP_API_KEY` | Optional bearer token for that adapter |
| `SAMPLECUT_API_KEY` | Optional Samplecut API key |
| `GROQ_API_KEY` | Optional Groq transcription fallback key |

Example setup (replace values with your own deployed service URLs and credentials):

```sh
wrangler secret put YTDLP_HOST_URL
wrangler secret put YTDLP_HOST_API_KEY
wrangler secret put YTDLP_API_URL
wrangler secret put OPENGRAB_URL
wrangler secret put OPENGRAB_TOKEN
wrangler secret put WAXTAP_API_URL
wrangler secret put WAXTAP_API_KEY
```

### Expected service APIs

- **yt-dlp-host:** `POST /get_audio` with `X-API-Key`, poll `GET /status/{task_id}`, then download the returned `file` path.
- **Poissac9/ytdlp-api:** `GET /stream/{videoId}` returns the audio stream.
- **OpenGrab:** `POST /api/jobs` with `quality: "audio"`, poll `GET /api/jobs/{job_id}` until `done`, then download `GET /api/jobs/{job_id}/file`.
- **WaxTap adapter:** the included adapter at `backend/waxtap-api` wraps the Go library because WaxTap itself is not a hosted HTTP API. The adapter accepts `POST /v1/audio` with JSON `{"url":"https://www.youtube.com/watch?v=VIDEO_ID","format":"mp3"}` and return the audio bytes directly with an accepted audio Content-Type. Build and deploy that Docker service separately; setting `WAXTAP_API_URL` alone does not create or host it.

All configured service URLs must use HTTPS. The Worker validates that yt-dlp-host file downloads remain on the configured service host.

**Hosting and availability:** these are not public free endpoints supplied by Novita Translate. You must deploy and operate each service yourself. The Poissac9/ytdlp-api project describes itself as personal/educational use only and explicitly warns against commercial use. WaxTap targets public videos; private, age-restricted, and login-gated videos are expected failures.

## Simple setup

Only one Cloudflare binding is required: **Workers AI**, named `AI`.

1. In Cloudflare, create a Worker named `novita-translate-whisper`.
2. Connect the Worker to Workers AI with the binding name `AI`.
3. Deploy the Worker code from `index.js`.
4. Configure whichever extractor service secrets you have deployed.
5. Optional: add `GROQ_API_KEY` to enable the secondary Groq transcriber.

The deployed Worker URL is `https://novita-translate-whisper.xacknarog.workers.dev`. The Chrome, Edge, and Firefox background scripts call its `/v1/transcribe/youtube` endpoint.

## Limits and notes

- Audio is limited to 18 MiB per request by this Worker.
- Extractors are attempted sequentially; a slow or unavailable service delays fallback to the next provider.
- Groq has its own account-level rate and audio-duration limits; enabling the secret does not increase those limits.
- A best-effort in-memory usage limit reduces repeated requests (five per IP per hour and one per video/IP per ten minutes). It is not a durable account quota and may reset when Cloudflare replaces a Worker isolate.
- Third-party services, quotas, APIs, and YouTube extraction compatibility can change.
- The Worker only processes videos the user is authorized to transcribe.
