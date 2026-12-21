# Novita Translate — YouTube Whisper Worker

This is a separate backend for the **YouTube Transcription** feature.

## What it does

Audio extraction uses this ordered fallback chain:

1. **YouTube Search and Download (RapidAPI)** — requests an audio download for the video.
2. **APIMemo YouTube MP3 (RapidAPI)** — obtains a temporary MP3 download URL.
3. **YouTube Info & Download (RapidAPI)** — starts an MP3 conversion job, polls its progress endpoint, then downloads the temporary MP3.
4. **Samplecut** — final alternative; existing integration retained.

If an extractor is missing its secret, unavailable, rejects the video, or returns an invalid/non-audio response, the Worker records the reason and tries the next provider.

The Worker uses Cloudflare Workers AI Whisper as the primary transcriber. If Cloudflare transcription fails or returns no text, it tries Groq `whisper-large-v3` as a secondary transcription provider when `GROQ_API_KEY` is configured.

Groq is a **transcription fallback**, not an audio extractor. The browser extension translates the returned transcript with the selected engine: MyMemory, Google Translate, or Mozhi.

This feature is independent of normal subtitle translation and **Find lyrics independently**. It does not use OCR, microphone access, tab capture, or manual audio uploads.

## Required Cloudflare configuration

Keep the existing Workers AI binding named **`AI`**.

Configure these secrets in the Cloudflare Worker (never commit API keys):

| Secret | Used by | Required |
|---|---|---|
| `RAPIDAPI_KEY` | YouTube Search and Download, APIMemo YouTube MP3, and YouTube Info & Download | Yes, to enable the RapidAPI extractors |
| `SAMPLECUT_API_KEY` | Samplecut | Optional; Samplecut also documents limited unauthenticated access |
| `GROQ_API_KEY` | Secondary transcription only | Optional |

The two RapidAPI integrations share the same `RAPIDAPI_KEY`; subscribe to both APIs in RapidAPI if you intend to use both. Each subscription has its own quota.

### Add secrets

From the `backend/cloudflare-whisper` directory, run:

```sh
npx wrangler secret put RAPIDAPI_KEY
# Optional:
npx wrangler secret put SAMPLECUT_API_KEY
npx wrangler secret put GROQ_API_KEY
```

You can also add these under **Cloudflare Dashboard → Workers & Pages → novita-translate-whisper → Settings → Variables and Secrets**.

## Provider details

### YouTube Search and Download (RapidAPI)

- RapidAPI host: `youtube-search-and-download.p.rapidapi.com`
- Endpoint used: `GET /video/download?id={videoId}&format=mp3`
- Authentication: `x-rapidapi-key` and `x-rapidapi-host`.
- APIMemo lists 500 requests/day on the free BASIC plan. The API's quota consumption for the download endpoint should be monitored in the RapidAPI dashboard.

### APIMemo YouTube MP3 (RapidAPI)

- RapidAPI host: `youtube-mp310.p.rapidapi.com`
- Endpoint used: `GET /download/mp3?url={youtubeUrl}`
- The response provides a temporary `downloadUrl`; the Worker immediately downloads it once.
- APIMemo lists 220 requests/day on the free BASIC plan.

### YouTube Info & Download (RapidAPI)

- RapidAPI host: `youtube-info-download-api.p.rapidapi.com`
- Start endpoint: `GET /ajax/download.php?format=mp3&url={youtubeUrl}&max_duration=180`
- Authentication: the shared `RAPIDAPI_KEY` with `x-rapidapi-key` and `x-rapidapi-host` headers.
- The Worker polls the returned `https://p.savenow.to/api/progress` URL every 1.5 seconds, up to 10 minutes. Progress polling is documented as free and does not count against the RapidAPI quota.
- When `progress=1000`, `success=1`, and `download_url` is present, the Worker immediately downloads the temporary MP3.
- The `max_duration=180` guard rejects videos longer than 180 minutes rather than opting into extended-duration price multipliers.
- The provider's Basic plan is advertised as free with 500 units/day; downloads consume units, so monitor the RapidAPI subscription and usage dashboard. The free quota is shared by all users of this Worker.

### Samplecut

- Endpoint: `POST https://api.samplecut.app/v1/downloads`
- Request: `{ url, format: "mp3", response: "file" }`
- The optional `SAMPLECUT_API_KEY` is sent as a Bearer token.
- Free limits and supported source lengths can change; consult Samplecut's current documentation.

## Deployment

1. Confirm the Worker is named `novita-translate-whisper`.
2. Confirm the Workers AI binding is named `AI`.
3. Add the secrets for the providers you have subscribed to.
4. Deploy the Worker from this directory:

```sh
npx wrangler deploy
```

The deployed Worker URL is `https://novita-translate-whisper.xacknarog.workers.dev`. The Chrome, Edge, and Firefox background scripts call `/v1/transcribe/youtube`.

## Limits and operational notes

- Audio is limited to **18 MiB per request** by this Worker.
- Extractors are attempted sequentially in the order listed above. A slow provider can delay the next fallback.
- The Worker only accepts HTTPS media URLs and validates that the returned media is audio before passing it to Whisper.
- A best-effort in-memory usage limit reduces repeated requests (five per IP per hour and one per video/IP per ten minutes). It is not a durable account quota and may reset when Cloudflare replaces a Worker isolate.
- API quotas are provider-side and may be shared by every user of this public Worker. Monitor usage and configure provider billing/limits to avoid unexpected charges.
- Third-party services, quotas, API response formats, and YouTube extraction compatibility can change. Test each integration with videos you are authorized to process before relying on it in production.
- Users are responsible for ensuring that their use of source media complies with applicable law and platform terms.
