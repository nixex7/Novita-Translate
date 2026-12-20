# Novita Translate email authentication and audio transcription backend

Separate Cloudflare Worker + D1 backend scaffold. It is not deployed.

## Included
- Passwordless email verification (six-digit code, ten-minute expiry).
- Resend email adapter; configure a verified sender.
- Hashed bearer sessions, 30-day expiry.
- 10,000 Novita application credits granted to each verified user per UTC day, tracked individually.
- Cloudflare Workers AI transcription using `@cf/openai/whisper-large-v3-turbo` for direct audio files served by administrator-approved HTTPS hosts.
- Audio URL fetching validates redirects and content type and caps input at 10 MB.
- No fixed 250-credit transcription fee is applied.

The 10,000 daily credits are an individual in-app allowance, not 10,000 Cloudflare AI neurons per user. Cloudflare AI billing and quotas remain at the Cloudflare account level. The displayed allowance is not yet a per-request usage cap; add measured rate limits and budget controls before public launch.

## YouTube and Auto-sync Lyrics
The extension detects the open YouTube video and accepts pasted original lyrics. It does not require subtitles or CC. The selected transcription engine is Cloudflare Workers AI Whisper.

**Important limitation:** Whisper requires audio bytes. A YouTube watch URL is not a direct audio file, and this Worker does not extract audio from arbitrary YouTube videos. Do not add undocumented scraping, stream extraction, proxying, or protection bypasses. YouTube's official caption-download API requires permission to edit the video's captions and is not a solution for arbitrary public videos.

To complete automatic sync for videos without subtitles, a separately licensed or otherwise authorized server-side audio-source provider must be selected and connected to the Worker. That connector is not configured or implemented yet. Until then, the extension must report that transcription cannot start rather than fabricate timestamps. No CC capture, microphone, tab capture, or user audio upload is used.

## Setup
1. Create D1 and replace `database_id` in `wrangler.toml`.
2. Apply schema: `npx wrangler d1 execute novita-translate-auth --remote --file=schema.sql`.
3. Set secrets: `npx wrangler secret put AUTH_SECRET` and `npx wrangler secret put RESEND_API_KEY`.
4. Verify sender domain with Resend and set `FROM_EMAIL` to that sender.
5. Set `ALLOWED_ORIGINS` to exact production extension origins.
6. Set `AUDIO_SOURCE_HOSTS` to exact trusted hostnames serving authorized audio files.
7. Configure Workers AI binding and deploy with `npx wrangler deploy`.

## API
- POST `/v1/auth/request-code`: email
- POST `/v1/auth/verify-code`: email and six-digit code
- GET `/v1/credits`: bearer token
- POST `/v1/transcriptions/audio-url`: bearer token and an approved direct `audioUrl`
- POST `/v1/auth/logout`: bearer token

## Not yet complete
- Authorized audio-source provider/resolver for YouTube video IDs.
- Automatic call from the extension to Whisper.
- Matching Whisper segments against pasted lyrics and rendering timed lyrics.
- Worker deployment, global AI budget guard, and production abuse controls.
