# Novita Translate email authentication and audio transcription backend

Separate Cloudflare Worker + D1 backend scaffold. It is not deployed.

## Included
- Passwordless email verification (six-digit code, ten-minute expiry).
- Local development can use a guarded console email adapter that prints one-time verification codes to the local Wrangler terminal; it requires explicit development-only flags and is rejected outside development mode. No personal mailbox or SMTP credentials are needed for local auth-flow testing.
- Production email delivery remains unconfigured until a transactional email API and verified sender are deliberately selected. The Worker does not need access to a personal inbox.
- Hashed bearer sessions, 30-day expiry.
- 10,000 Novita application credits granted to each verified user per UTC day, tracked individually.
- Cloudflare Workers AI transcription using `@cf/openai/whisper-large-v3-turbo`.
- Automatic audio extraction fallback chain: Samplecut → Firecrawl. RapidAPI is deferred and is not part of the active code path.
- Direct audio URL fetching validates HTTPS hosts, redirects, content type, and caps input at 10 MB using a bounded stream reader.
- Worker JSON request bodies are capped at 8 KB; CORS denies browser origins unless explicitly allowlisted (or an intentional `*` is configured).
- Email verification is limited to one code per minute, five per email per hour, and five verification attempts per code.
- Each successful transcription costs a fixed 250 application credits. Credits are reserved atomically before audio extraction/AI work, refunded automatically when the transcription endpoint returns an error or throws, and cannot push a user's daily balance below zero.

The 10,000 daily credits are an individual in-app allowance, not 10,000 Cloudflare AI neurons per user. Cloudflare AI billing and quotas remain at the Cloudflare account level. Each transcription reserves 250 credits atomically against the user's UTC-day balance before provider or AI work begins. Failed transcription requests refund the reservation; successful requests keep the charge. The database condition prevents concurrent requests from overspending the daily allowance. Per-email verification throttles are not a substitute for global AI budget controls or abuse monitoring; those remain launch blockers.

## Auto-sync Lyrics audio path

The extension detects the current YouTube video ID, sends authorized audio for Whisper transcription, then translates Whisper's timestamped segments with the selected browser translation engine. No manually pasted lyrics, caption scraping, microphone capture, tab capture, or manual audio uploads are used.

**Cloudflare Whisper is the only transcription engine.** The Worker tries these audio extraction providers in order:

1. **Samplecut** — POST `https://api.samplecut.app/v1/downloads` with `response: "file"`; the Worker receives MP3 bytes directly. No API key is required. Its published anonymous limit is 10 calls per 10 minutes per source IP, videos up to 60 minutes, and availability is best-effort without an SLA. The optional `SAMPLECUT_API_KEY` can be used if Samplecut issues a key with its own limits.
2. **Firecrawl** — POST `https://api.firecrawl.dev/v2/scrape` with `formats: ["audio"]`. The API returns a signed Google Cloud Storage MP3 URL. Audio extraction costs 5 credits per video page. Firecrawl documents audio extraction at 5 credits per page. Check the current plan balance and limits in the Firecrawl account before testing; the theoretical call count depends on the account's available credits.
RapidAPI is intentionally deferred for a later update. It is not called by the Worker and requires no key or download-host configuration at this stage. Provider API contracts were checked against the current official Firecrawl and Samplecut documentation; that does not replace a live credentialed test from this Worker.

If one extraction provider fails, the Worker tries the next. Only after audio bytes are obtained does it call Cloudflare Whisper once. The response reports `audioSource` and `providersTried`. If all sources fail, the Worker returns `ALL_AUDIO_PROVIDERS_FAILED` and does not pretend transcription succeeded.

### Provider configuration

- `FIRECRAWL_API_KEY` — optional; Firecrawl documents limited unauthenticated access and uses this key for higher rate limits.
- `SAMPLECUT_API_KEY` — optional; Samplecut's anonymous API can be used without a key.
- `AUDIO_SOURCE_HOSTS` — approved hostnames for the separate `/v1/transcriptions/audio-url` endpoint.

Set credentials as Worker secrets (only when you have them):
```sh
npx wrangler secret put FIRECRAWL_API_KEY
npx wrangler secret put SAMPLECUT_API_KEY
```
Never put provider credentials in extension files or `wrangler.toml`. RapidAPI setup will be documented when that provider is added later.

### Important limits and authorization

- These services are third-party extraction providers, not official YouTube audio APIs. Public visibility does not grant permission to download or process a video's audio. Use them only for content you own or are otherwise authorized to process, and comply with each provider's terms.
- Provider availability is not guaranteed. YouTube may block a source, a provider may change its response, and free quotas/rate limits can change.
- The Worker currently accepts at most 10 MB of audio for Whisper and enforces that limit while streaming the response, even when the provider omits Content-Length. Long or high-bitrate audio may exceed this limit; no automatic chunking is implemented.
- Samplecut documents an anonymous limit of 10 calls per 10 minutes per source IP. Requests from a shared Cloudflare Worker egress IP can therefore share that allowance.
- Firecrawl signed audio URLs expire; the Worker fetches them immediately and does not store the URL.

## Local development without email or SMTP

To test registration and code verification locally without connecting any mailbox, create an untracked file named `.dev.vars` in this directory with:

```dotenv
EMAIL_PROVIDER=console
APP_ENV=development
ENABLE_DEV_EMAIL_CODES=true
```

Then run `npx wrangler dev`. Request a verification code and read the one-time code in the same local terminal running Wrangler. Enter it in the extension to test verification and session creation. The code remains hashed in D1; the development adapter only prints the generated code locally.

These flags are deliberately required together. The console provider refuses to run if either development flag is missing or if `APP_ENV` is not `development`. Do not add these values to production Worker variables or commit `.dev.vars`. This mode is for local development only; it does not send real email and is not a production authentication solution.

## Production setup (email provider intentionally deferred)

1. Confirm the existing D1 database and schema; do not recreate them.
2. Set a strong `AUTH_SECRET` as a Worker secret.
3. Set `ALLOWED_ORIGINS` to exact production extension origins.
4. Configure the Workers AI binding and approved audio-source hosts.
5. Choose a transactional email API only when ready; it should use a server-side API token and verified sender identity, not credentials to a personal inbox.
6. Finish global AI budget guards, abuse controls, and provider tests before any deployment.

The Worker is not ready for production while email delivery and the remaining launch blockers are unconfigured. Do not deploy it yet.
Do not deploy this Worker until the operator has configured the required secrets and verified provider behavior.

## First end-to-end test (Chrome)

The GitHub Actions workflow builds a temporary Chrome package named `Novita-Translate-Chrome-AutoSync-test`. Download it from the successful workflow run's **Artifacts** section, extract the ZIP, then open `chrome://extensions`, enable Developer mode, and choose **Load unpacked**. Select the extracted extension folder. This branch currently packages Chrome only; Edge and Firefox packages are not included in this backend test build.

Before deploying the Worker:

1. From `backend/cloudflare-auth`, run `npx wrangler login`.
2. Create D1 with `npx wrangler d1 create novita-translate-auth`, then copy the returned database ID into `wrangler.toml`.
3. Apply the schema with `npx wrangler d1 execute novita-translate-auth --remote --file=schema.sql`.
4. In `wrangler.toml`, replace `ALLOWED_ORIGINS` with the exact origin `chrome-extension://YOUR_EXTENSION_ID`. Get the ID from the extension card at `chrome://extensions` after loading the package. Replace `FROM_EMAIL` with an address on a sender domain verified in Resend. Set `AUDIO_SOURCE_HOSTS` only if you intend to use the separate direct-audio URL endpoint.
5. Add secrets with `npx wrangler secret put AUTH_SECRET` and `npx wrangler secret put RESEND_API_KEY`. Use an `AUTH_SECRET` of at least 32 characters. `FIRECRAWL_API_KEY` and `SAMPLECUT_API_KEY` are optional; Samplecut's documented anonymous API can be used without a key.
6. Confirm the `AI` binding in `wrangler.toml`, then deploy with `npx wrangler deploy`.
7. In the extension popup, paste the Worker URL into the backend URL field, save, request an email code, and verify it.
8. Open a YouTube video you own or are authorized to process, open **Auto-sync lyrics**, paste its original lyrics, and run the synchronization test.

Do not paste account secrets into chat or commit them to Git. Firecrawl and Samplecut availability, their free quotas, and Cloudflare AI billing remain external service constraints. A successful mock test does not establish a successful live provider call.

## API

- POST `/v1/auth/request-code`: email
- POST `/v1/auth/verify-code`: email and six-digit code
- GET `/v1/credits`: bearer token
- POST `/v1/transcriptions/audio-url`: bearer token and an approved direct `audioUrl`
- POST `/v1/transcriptions/youtube`: bearer token and detected `videoId`; tries extraction providers in order, then calls Cloudflare Whisper
- POST `/v1/auth/logout`: bearer token

## Not yet complete

- Live provider tests with Firecrawl and Samplecut; neither provider has been verified end-to-end from this repository.\n- Production email delivery is not configured. Local console-code mode is available for development; no mailbox credentials are required or supported.
- End-to-end testing against content the operator is authorized to process.
- RapidAPI integration is deferred to a later update.
- Safe audio chunking or a supported long-audio workflow; the current direct-audio limit is 10 MB.
- Global AI budget guard, measured rate limits, and production abuse controls.
- Deployment and browser testing. This Worker is not deployed.
