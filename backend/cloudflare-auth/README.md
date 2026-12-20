# Novita Translate email authentication and audio transcription backend

Separate Cloudflare Worker + D1 backend scaffold. It is not deployed by this commit.

## Included
- Passwordless email verification (six-digit code, ten-minute expiry).
- Resend email adapter; configure a verified sender.
- Hashed bearer sessions, 30-day expiry.
- 10,000 Novita application credits granted to each verified user per UTC day, tracked individually.
- Guarded audio URL transcription using Cloudflare Workers AI `@cf/openai/whisper-large-v3-turbo`.
- Audio URL fetching is restricted to administrator-configured HTTPS hostnames, validates redirects, checks content type, and caps input at 10 MB.
- **No fixed 250-credit transcription fee is applied.** The transcription endpoint does not deduct Novita application credits.

**Important:** The 10,000 daily credits are an individual in-app allowance, not 10,000 Cloudflare AI neurons per user. Cloudflare AI billing/quotas remain at the Cloudflare account level and are shared by workloads in that account. Since transcription currently does not deduct the in-app allowance, this allowance is a displayed/accounting balance rather than a per-request usage cap. Add a measured, explicitly defined usage policy before treating it as a spendable quota or opening the endpoint publicly.

## Critical YouTube limitation
This Worker does **not** extract media from arbitrary YouTube watch URLs. A YouTube watch page is not a direct audio file. The YouTube Data API only allows downloading caption tracks when the authenticated user has permission to edit those captions. Do not add an undocumented scraper, extractor, proxy, or protection bypass. For videos the user does not control, use available public transcript sources where permitted, or a separately licensed/authorized audio source. A source must return a direct audio file on a hostname configured in `AUDIO_SOURCE_HOSTS`.

## Setup
1. Create D1 and replace `database_id` in `wrangler.toml`.
2. Apply schema: `npx wrangler d1 execute novita-translate-auth --remote --file=schema.sql`.
3. Set secrets: `npx wrangler secret put AUTH_SECRET` and `npx wrangler secret put RESEND_API_KEY`.
4. Verify sender domain with Resend and set `FROM_EMAIL` to that sender.
5. Set `ALLOWED_ORIGINS` to exact production extension origins.
6. Set `AUDIO_SOURCE_HOSTS` to exact trusted hostnames that serve audio files (comma-separated; wildcard subdomains may be configured with `*.example.com`). Do not use a generic public URL fetcher.
7. Configure Cloudflare Workers AI binding (already declared in `wrangler.toml`).
8. Deploy: `npx wrangler deploy`.

## API
- POST `/v1/auth/request-code`: `{ "email": "person@example.com" }`
- POST `/v1/auth/verify-code`: `{ "email": "person@example.com", "code": "123456" }` (returns bearer token)
- GET `/v1/credits`: bearer token
- POST `/v1/transcriptions/audio-url`: bearer token and `{ "audioUrl": "https://approved-host.example/audio.mp3" }`
- POST `/v1/auth/logout`: bearer token

The transcription endpoint returns `transcript`, `segments`, and `vtt` where provided by Whisper. The audio URL must be from a host explicitly allowlisted by the operator. No fixed Novita-credit charge is made for this request.

## Not yet complete
- No arbitrary-YouTube audio extraction is implemented.
- No public YouTube captions are downloaded: the official caption download API requires caption-edit permission.
- No lyric-to-transcript matching or YouTube overlay is connected yet.
- The extension login UI is only partially integrated and this Worker has not been deployed.
- A global Cloudflare AI budget guard/queue and production abuse controls are still required before public launch.
