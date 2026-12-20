# Novita Translate email authentication and audio transcription backend

Separate Cloudflare Worker + D1 backend scaffold. It is not deployed.

## Included
- Passwordless email verification (six-digit code, ten-minute expiry).
- Resend email adapter; configure a verified sender.
- Hashed bearer sessions, 30-day expiry.
- 10,000 Novita application credits granted to each verified user per UTC day, tracked individually.
- Cloudflare Workers AI transcription using `@cf/openai/whisper-large-v3-turbo`.
- Audio URL fetching validates HTTPS hosts, redirects, content type, and caps input at 10 MB.
- No fixed 250-credit transcription fee is applied.

The 10,000 daily credits are an individual in-app allowance, not 10,000 Cloudflare AI neurons per user. Cloudflare AI billing and quotas remain at the Cloudflare account level. The displayed allowance is not yet a per-request usage cap; add measured rate limits and budget controls before public launch.

## Auto-sync Lyrics audio path

The extension detects the current YouTube video ID and accepts pasted original lyrics. It does not use captions/CC, microphone capture, tab capture, or manual audio uploads.

**Cloudflare Whisper is the only transcription engine.** The Worker does not treat a YouTube watch URL or video ID as audio. It calls an administrator-configured authorized audio resolver (`AUDIO_RESOLVER_URL` + `AUDIO_RESOLVER_TOKEN`) with the detected video ID. That resolver must return a direct HTTPS audio URL for content the operator is authorized to process. The Worker validates the returned host against `AUDIO_SOURCE_HOSTS`, downloads the audio bytes, and sends them to Cloudflare Whisper. The extension then compares Whisper's timed segments with the pasted lyrics and displays matched lines over the video.

There is currently **no resolver implementation, provider credential, or free universal YouTube-audio source included or configured**. YouTube's official Data API does not provide an audio-download endpoint for arbitrary public videos. Do not add undocumented scraping, stream extraction, proxying, or protection bypasses. Public visibility alone does not grant permission to download or process a video's audio. When no authorized audio source is available, the Worker returns the explicit `AUDIO_SOURCE_NOT_CONFIGURED` or source-failure error instead of pretending transcription succeeded.

This design intentionally removes Tornado, Wordcab, and Wyzie integrations: they are not part of the zero-cost, Cloudflare-Whisper-only path.

## Setup
1. Create D1 and replace `database_id` in `wrangler.toml`.
2. Apply schema: `npx wrangler d1 execute novita-translate-auth --remote --file=schema.sql`.
3. Set secrets: `npx wrangler secret put AUTH_SECRET` and `npx wrangler secret put RESEND_API_KEY`.
4. Verify sender domain with Resend and set `FROM_EMAIL` to that sender.
5. Set `ALLOWED_ORIGINS` to exact production extension origins.
6. Configure an authorized resolver endpoint and set `AUDIO_RESOLVER_URL` and `AUDIO_RESOLVER_TOKEN`.
7. Set `AUDIO_SOURCE_HOSTS` to exact trusted hostnames serving its audio files.
8. Configure the Workers AI binding and deploy with `npx wrangler deploy`.

Do not put secrets in `wrangler.toml` or extension files.

## API
- POST `/v1/auth/request-code`: email
- POST `/v1/auth/verify-code`: email and six-digit code
- GET `/v1/credits`: bearer token
- POST `/v1/transcriptions/audio-url`: bearer token and an approved direct `audioUrl`
- POST `/v1/transcriptions/youtube`: bearer token and detected `videoId`; resolve authorized audio, then call Cloudflare Whisper
- POST `/v1/auth/logout`: bearer token

## Not yet complete
- Implementing or selecting a genuinely authorized audio resolver with a sustainable free allowance; none is configured.
- End-to-end testing against videos the operator is authorized to process.
- Safe audio chunking or a supported long-audio workflow; the current direct-audio limit is 10 MB.
- Global AI budget guard, measured rate limits, and production abuse controls.
- Deployment and browser testing. This Worker is not deployed.
