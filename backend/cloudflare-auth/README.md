# Novita Translate email authentication and audio transcription backend

Separate Cloudflare Worker + D1 backend scaffold. It is not deployed.

## Included
- Passwordless email verification (six-digit code, ten-minute expiry).
- Resend email adapter; configure a verified sender.
- Hashed bearer sessions, 30-day expiry.
- 10,000 Novita application credits granted to each verified user per UTC day, tracked individually.
- Cloudflare Workers AI transcription using `@cf/openai/whisper-large-v3-turbo`.
- Automatic audio extraction fallback chain: Firecrawl → Samplecut → YouTube to Mp4/Mp3 (OpenAPIs on RapidAPI).
- Direct audio URL fetching validates HTTPS hosts, redirects, content type, and caps input at 10 MB.
- No fixed 250-credit transcription fee is applied.

The 10,000 daily credits are an individual in-app allowance, not 10,000 Cloudflare AI neurons per user. Cloudflare AI billing and quotas remain at the Cloudflare account level. The displayed allowance is not yet a per-request usage cap; add measured rate limits and budget controls before public launch.

## Auto-sync Lyrics audio path

The extension detects the current YouTube video ID and accepts pasted original lyrics. It does not use captions/CC, microphone capture, tab capture, or manual audio uploads.

**Cloudflare Whisper is the only transcription engine.** The Worker tries these audio extraction providers in order:

1. **Firecrawl** — POST `https://api.firecrawl.dev/v2/scrape` with `formats: ["audio"]`. The API returns a signed Google Cloud Storage MP3 URL. Audio extraction costs 5 credits per video page. The published free tier is 1,000 credits/month, so the theoretical ceiling is about 200 audio extractions/month before other usage and rate limits.
2. **Samplecut** — POST `https://api.samplecut.app/v1/downloads` with `response: "file"`; the Worker receives MP3 bytes directly. No API key is required. Its published anonymous limit is 10 calls per 10 minutes per source IP, videos up to 60 minutes, and availability is best-effort without an SLA. The optional `SAMPLECUT_API_KEY` can be used if Samplecut issues a key with its own limits.
3. **YouTube to Mp4/Mp3 by OpenAPIs (RapidAPI)** — GET `https://youtube-to-mp4-mp3.p.rapidapi.com/api/audio-info?url=...` with the `X-RapidAPI-Key` and `X-RapidAPI-Host` headers. The published endpoint returns audio information in JSON; the Worker searches the response for a direct audio/download URL and downloads it. Its Basic plan currently advertises 100 requests/day and a 10,240 MB/month bandwidth allowance, then $0.001/MB; review RapidAPI's current terms and charges before enabling it.

If one extraction provider fails, the Worker tries the next. Only after audio bytes are obtained does it call Cloudflare Whisper once. The response reports `audioSource` and `providersTried`. If all sources fail, the Worker returns `ALL_AUDIO_PROVIDERS_FAILED` and does not pretend transcription succeeded.

### Provider configuration

- `FIRECRAWL_API_KEY` — optional; Firecrawl documents limited unauthenticated access and uses this key for higher rate limits.
- `SAMPLECUT_API_KEY` — optional; Samplecut's anonymous API can be used without a key.
- `RAPIDAPI_KEY` — required to use the RapidAPI fallback.
- `RAPIDAPI_HOST` — optional; defaults to `youtube-to-mp4-mp3.p.rapidapi.com`.
- `RAPIDAPI_AUDIO_HOSTS` — comma-separated exact hostnames (or explicit `*.domain` entries) allowed for the direct download URL returned by RapidAPI. This is intentionally required to prevent the Worker from fetching arbitrary URLs.
- `AUDIO_SOURCE_HOSTS` — retained for the separate `/v1/transcriptions/audio-url` endpoint and may also be included in the RapidAPI download allowlist.

Set credentials as Worker secrets (only when you have them):
```sh
npx wrangler secret put FIRECRAWL_API_KEY
npx wrangler secret put RAPIDAPI_KEY
npx wrangler secret put SAMPLECUT_API_KEY
```
Set `RAPIDAPI_AUDIO_HOSTS` as a non-secret value in `wrangler.toml` under `[vars]`, replacing its placeholder with the exact download hostname observed in the RapidAPI response. `RAPIDAPI_HOST` is optional and defaults to the OpenAPIs host shown above. Never put provider credentials in extension files or `wrangler.toml`.

### Important limits and authorization

- These services are third-party extraction providers, not official YouTube audio APIs. Public visibility does not grant permission to download or process a video's audio. Use them only for content you own or are otherwise authorized to process, and comply with each provider's terms.
- Provider availability is not guaranteed. YouTube may block a source, a provider may change its response, and free quotas/rate limits can change.
- The Worker currently accepts at most 10 MB of audio for Whisper. Long or high-bitrate audio may exceed this limit; no automatic chunking is implemented.
- Samplecut's anonymous limit is per source IP. Requests from a shared Cloudflare Worker egress IP can therefore share that allowance.
- RapidAPI's documented `audio-info` endpoint response may vary. If it does not return a direct audio/download URL, the Worker will mark that provider as failed and continue/return the provider diagnostics.
- Firecrawl signed audio URLs expire; the Worker fetches them immediately and does not store the URL.

## Setup

1. Create D1 and replace `database_id` in `wrangler.toml`.
2. Apply schema: `npx wrangler d1 execute novita-translate-auth --remote --file=schema.sql`.
3. Set secrets: `npx wrangler secret put AUTH_SECRET` and `npx wrangler secret put RESEND_API_KEY`.
4. Verify sender domain with Resend and set `FROM_EMAIL` to that sender.
5. Set `ALLOWED_ORIGINS` to exact production extension origins.
6. Configure the Workers AI binding.
7. Add provider secrets/allowlists as described above.
8. Deploy only after configuring rate limits, budget guards, D1, Resend, and testing the extraction chain.

Do not deploy this Worker until the operator has configured the required secrets and verified provider behavior.

## API

- POST `/v1/auth/request-code`: email
- POST `/v1/auth/verify-code`: email and six-digit code
- GET `/v1/credits`: bearer token
- POST `/v1/transcriptions/audio-url`: bearer token and an approved direct `audioUrl`
- POST `/v1/transcriptions/youtube`: bearer token and detected `videoId`; tries extraction providers in order, then calls Cloudflare Whisper
- POST `/v1/auth/logout`: bearer token

## Not yet complete

- Live provider tests with actual Firecrawl and RapidAPI credentials; no provider account/key has been configured in this repository.
- End-to-end testing against content the operator is authorized to process.
- Confirming RapidAPI's live `audio-info` response schema and the actual download hostname for the subscribed account.
- Safe audio chunking or a supported long-audio workflow; the current direct-audio limit is 10 MB.
- Global AI budget guard, measured rate limits, and production abuse controls.
- Deployment and browser testing. This Worker is not deployed.
