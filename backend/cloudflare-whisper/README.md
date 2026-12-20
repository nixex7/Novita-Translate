# Novita Translate — YouTube Whisper Worker

This is a small, separate backend for the **YouTube Transcription** button.

## What it does

1. Tries Samplecut first to retrieve audio from the YouTube video (API key optional).
2. If Samplecut fails, tries Firecrawl when its optional API key is configured.
3. Sends the audio to Cloudflare Workers AI Whisper.
4. Returns the original transcript and timestamped segments to Novita Translate.
5. The browser extension translates each segment with the user's selected engine: MyMemory, Google Translate, or Mozhi.

This feature is independent of normal subtitle translation and **Find lyrics independently**. It does not use email login, a custom account system, a D1 database, custom credits, OCR, microphone access, tab capture, or manual audio uploads.

## Simple setup

Only one Cloudflare binding is required: **Workers AI**, named `AI`. There is no D1 database or schema to create.

1. In Cloudflare, create a Worker named `novita-translate-whisper`.
2. Connect the Worker to Workers AI with the binding name `AI`.
3. Deploy the Worker code from `index.js`.

The deployed Worker URL is `https://novita-translate-whisper.xacknarog.workers.dev`. The Chrome, Edge, and Firefox background scripts are configured to call its `/v1/transcribe/youtube` endpoint.

Firecrawl is optional. If you want the fallback, add `FIRECRAWL_API_KEY` as a Worker secret. Without it, Samplecut still runs as the primary provider and the Worker reports a clear error if extraction fails. `SAMPLECUT_API_KEY` is also optional.

## Limits and notes

- Audio is limited to 10 MB.
- A best-effort in-memory usage limit reduces repeated requests (five per IP per hour and one per video/IP per ten minutes). It is not a durable account quota and may reset when Cloudflare replaces a Worker isolate.
- Samplecut and Firecrawl are third-party providers; their availability, terms, and free quotas can change.
- The Worker only processes videos the user is authorized to transcribe.
- The Worker URL has been configured in the three extension source packages, but live end-to-end transcription still needs to be tested from an installed extension.
