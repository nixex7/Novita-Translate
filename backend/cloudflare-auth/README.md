# Novita Translate email authentication and credits

Separate Cloudflare Worker + D1 backend scaffold. It is not deployed by this commit.

## Included
- Passwordless email verification (six-digit code, ten-minute expiry).
- Resend email adapter; configure a verified sender.
- Hashed bearer sessions, 30-day expiry.
- 10,000 Novita application credits per verified email per UTC day.
- Atomic D1 credit deductions; per-email verification throttling and code-attempt limit.

**Important:** these are Novita application credits, not additional Cloudflare Workers AI neurons. Cloudflare AI free-tier/billing limits remain shared at the Cloudflare account level. A global Cloudflare AI budget guard and queue are required before serving transcription to multiple accounts.

## Setup
1. Create D1 and replace `database_id` in `wrangler.toml`.
2. Apply schema: `npx wrangler d1 execute novita-translate-auth --remote --file=schema.sql`.
3. Set secrets: `npx wrangler secret put AUTH_SECRET` and `npx wrangler secret put RESEND_API_KEY`.
4. Verify sender domain with Resend and set `FROM_EMAIL` to that sender.
5. Set `ALLOWED_ORIGINS` to exact production extension origins; do not leave wildcard in production.
6. Deploy: `npx wrangler deploy`.

## API
- POST `/v1/auth/request-code`: `{ "email": "person@example.com" }`
- POST `/v1/auth/verify-code`: `{ "email": "person@example.com", "code": "123456" }` (returns bearer token)
- GET `/v1/credits`: bearer token
- POST `/v1/credits/consume`: bearer token and `{ "amount": 100 }`
- POST `/v1/auth/logout`: bearer token

## Remaining integration
This backend does not yet extract YouTube audio, run Whisper, reserve/refund credits around a transcription job, or connect login UI to the browser extension. The current main branch has no extension source tree; the recovered v1.8.6 package source is separate from main. Those pieces must be integrated and tested before this can be used by end users. Never expose arbitrary client-selected credit deductions as a production transcription billing interface; validate the operation and cost on the server.
