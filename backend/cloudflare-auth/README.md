# Novita Translate email authentication and audio transcription backend

Separate Cloudflare Worker + D1 backend scaffold. It is not deployed.

## Included
- Passwordless email verification (six-digit code, ten-minute expiry).
- Resend email adapter; configure a verified sender.
- Hashed bearer sessions, 30-day expiry.
- 10,000 Novita application credits granted to each verified user per UTC day, tracked individually.
- Cloudflare Workers AI transcription using `@cf/openai/whisper-large-v3-turbo` for audio resolved by an administrator-configured, authorized provider and served by administrator-approved HTTPS hosts.
- Audio URL fetching validates redirects and content type and caps input at 10 MB.
- No fixed 250-credit transcription fee is applied.

The 10,000 daily credits are an individual in-app allowance, not 10,000 Cloudflare AI neurons per user. Cloudflare AI billing and quotas remain at the Cloudflare account level. The displayed allowance is not yet a per-request usage cap; add measured rate limits and budget controls before public launch.

## YouTube and Auto-sync Lyrics
The extension detects the open YouTube video and accepts pasted original lyrics. It does not require subtitles or CC. The selected transcription engine is Cloudflare Workers AI Whisper.

**Important limitation:** Whisper requires audio bytes. A YouTube watch URL is not a direct audio file, and this Worker does not extract audio from arbitrary YouTube videos. Do not add undocumented scraping, stream extraction, proxying, or protection bypasses. YouTube's official caption-download API requires permission to edit the video's captions and is not a solution for arbitrary public videos.

The Worker exposes an authenticated `POST /v1/transcriptions/youtube` route. It now tries configured providers automatically in this order: (1) administrator-configured direct-audio resolver (`AUDIO_RESOLVER_URL` + `AUDIO_RESOLVER_TOKEN`) followed by Cloudflare Whisper; (2) Tornado API audio-only delivery (`TORNADO_API_KEY`) followed by Cloudflare Whisper; (3) Wordcab YouTube URL transcription (`WORDCAB_API_KEY`); and (4) Wyzie URL transcription (`WYZIE_API_KEY`). The first successful provider supplies timed segments for lyric matching. The Tornado adapter polls its job and fetches the delivered audio from a host listed in `AUDIO_SOURCE_HOSTS`. Wordcab and Wyzie return timed transcripts directly and are not audio-byte sources for Cloudflare Whisper. Provider keys are server-side secrets only. No provider is preconfigured; the route reports which configured providers failed or that none are configured. Use third-party processing only for content you own, have licensed, or are otherwise authorized to process; public visibility alone does not grant reuse rights. Tornado bills by delivered volume; Wyzie URL transcription is a Pro feature charged at 85 requests per started minute (check its current dashboard balance and terms before enabling); Wordcab pricing depends on its account plan. The extension matches timed segments against pasted lyrics and does not invent timestamps. No CC capture, microphone, tab capture, or user audio upload is used.

## Setup
1. Create D1 and replace `database_id` in `wrangler.toml`.
2. Apply schema: `npx wrangler d1 execute novita-translate-auth --remote --file=schema.sql`.
3. Set secrets: `npx wrangler secret put AUTH_SECRET` and `npx wrangler secret put RESEND_API_KEY`.
4. Verify sender domain with Resend and set `FROM_EMAIL` to that sender.
5. Set `ALLOWED_ORIGINS` to exact production extension origins.
6. Set `AUDIO_SOURCE_HOSTS` to exact trusted hostnames serving authorized audio files.
7. Set `AUDIO_RESOLVER_TOKEN` only if using a direct-audio resolver.
8. Optional provider secrets (only add providers you have approved and configured): `npx wrangler secret put TORNADO_API_KEY`, `npx wrangler secret put WORDCAB_API_KEY`, and `npx wrangler secret put WYZIE_API_KEY`.
9. For Tornado, configure its delivery destination (prefer your own Cloudflare R2 bucket) and add the resulting public host name to `AUDIO_SOURCE_HOSTS`. Do not put API keys in `wrangler.toml` or extension files.
10. Configure Workers AI binding and deploy with `npx wrangler deploy`.

## API
- POST `/v1/auth/request-code`: email
- POST `/v1/auth/verify-code`: email and six-digit code
- GET `/v1/credits`: bearer token
- POST `/v1/transcriptions/audio-url`: bearer token and an approved direct `audioUrl`
- POST `/v1/transcriptions/youtube`: bearer token and detected `videoId`; resolves authorized audio, then calls Cloudflare Whisper
- POST `/v1/auth/logout`: bearer token

## Not yet complete
- Adding provider credentials, an authorized Tornado storage destination, and approved delivery hostnames; no third-party key is included in this repository.
- End-to-end testing against videos the operator is authorized to process, including long videos and restricted/region-blocked cases.
- Increasing the current 10 MB direct-audio limit or adding safe audio chunking for long videos; long media may currently fail the Whisper path.
- Wordcab/Wyzie polling is bounded by the Worker request duration; unusually long jobs may need a durable job queue and a separate poll endpoint.
- Global AI budget guard, measured rate limits, and production abuse controls.
