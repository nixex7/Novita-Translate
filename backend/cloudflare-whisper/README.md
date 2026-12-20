# Novita Translate — YouTube Whisper Worker

This is a small, separate backend for the **YouTube Transcription** button.

## What it does

1. Tries Samplecut first to retrieve audio from the YouTube video.
2. If Samplecut fails, tries Firecrawl when its optional API key is configured.
3. Sends the audio to Cloudflare Workers AI Whisper.
4. Returns the original transcript and timestamped segments to Novita Translate.
5. The browser extension translates each segment with the user's selected engine: MyMemory, Google Translate, or Mozhi.

This feature is independent of normal subtitle translation and **Find lyrics independently**. It does not use email login, a custom account system, a D1 database, custom credits, OCR, microphone access, tab capture, or manual audio uploads.

## Simple setup

Only one Cloudflare binding is required: **Workers AI**, named `AI`. There is no D1 database or schema to create.

1. In Cloudflare, create a Worker named `novita-translate-whisper`.
2. Connect the Worker to Workers AI with the binding name `AI` (the included `wrangler.toml` already declares it).
3. Deploy this folder with Wrangler.
4. Copy the resulting `workers.dev` URL into `NOVITA_TRANSCRIPTION_WORKER_URL` in the Chrome, Edge, and Firefox `background.js` files, then rebuild the extension packages.

Firecrawl is optional. If you want the fallback, add `FIRECRAWL_API_KEY` as a Worker secret. Without it, Samplecut still runs as the primary provider and the Worker reports a clear error if extraction fails. `SAMPLECUT_API_KEY` is also optional.

## Limits and notes

- Audio is limited to 10 MB.
- A best-effort in-memory usage limit reduces repeated requests (five per IP per hour and one per video/IP per ten minutes). It is not a durable account quota and may reset when Cloudflare replaces a Worker isolate.
- Samplecut and Firecrawl are third-party providers; their availability, terms, and free quotas can change.
- The Worker only processes videos the user is authorized to transcribe.
- This repository change does not deploy the Worker. A real end-to-end test is still required after deployment.
