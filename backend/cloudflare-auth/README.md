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

The Worker now exposes an authenticated `POST /v1/transcriptions/youtube` route. It sends the detected 11-character video ID to an administrator-configured resolver (`AUDIO_RESOLVER_URL`), authenticates with `AUDIO_RESOLVER_TOKEN`, expects JSON `{ "audioUrl": "https://..." }`, validates that URL against `AUDIO_SOURCE_HOSTS`, fetches the audio, and sends the bytes to Cloudflare Whisper. The resolver must be a provider you are authorized to use for this purpose and must return a direct audio URL; this project does not include or endorse a YouTube scraper or undocumented extractor. No provider is selected or configured yet, so the new route will return a clear unavailable error until an eligible provider and its credentials are supplied. The extension then matches Whisper's timestamped segments against the pasted lyric lines and displays only sufficiently confident matches; it does not invent timestamps. No CC capture, microphone, tab capture, or user audio upload is used.

## Setup
1. Create D1 and replace `database_id` in `wrangler.toml`.
2. Apply schema: `npx wrangler d1 execute novita-translate-auth --remote --file=schema.sql`.
3. Set secrets: `npx wrangler secret put AUTH_SECRET` and `npx wrangler secret put RESEND_API_KEY`.
4. Verify sender domain with Resend and set `FROM_EMAIL` to that sender.
5. Set `ALLOWED_ORIGINS` to exact production extension origins.
6. Set `AUDIO_SOURCE_HOSTS` to exact trusted hostnames serving authorized audio files.
7. Set the resolver credential with `npx wrangler secret put AUDIO_RESOLVER_TOKEN`.\n8. Configure Workers AI binding and deploy with `npx wrangler deploy`.

## API
- POST `/v1/auth/request-code`: email
- POST `/v1/auth/verify-code`: email and six-digit code
- GET `/v1/credits`: bearer token
- POST `/v1/transcriptions/audio-url`: bearer token and an approved direct `audioUrl`
- POST `/v1/transcriptions/youtube`: bearer token and detected `videoId`; resolves authorized audio, then calls Cloudflare Whisper
- POST `/v1/auth/logout`: bearer token

## Not yet complete
- Authorized audio-source provider/resolver for YouTube video IDs.
- Automatic call from the extension to Whisper.
- Matching Whisper segments against pasted lyrics and rendering timed lyrics.
- Worker deployment, global AI budget guard, and production abuse controls.
