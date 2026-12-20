# YouTube Transcription

The independent **YouTube Transcription** button follows this flow:

**YouTube video → Samplecut → optional Firecrawl fallback → Cloudflare Workers AI Whisper → timestamped transcript → selected Novita translation engine.**

The original transcript is preserved alongside translated segments. The feature is separate from the regular subtitle translator and **Find lyrics independently**.

No email login, D1 database, custom credits, OCR, microphone, tab capture, or manual audio upload is required. Cloudflare setup only needs a Worker with the Workers AI binding named `AI`. Firecrawl is optional and requires its API key only when that fallback is wanted.

## Deployed Worker

The current Worker endpoint is:

`https://novita-translate-whisper.xacknarog.workers.dev/v1/transcribe/youtube`

The Chrome, Edge, and Firefox background scripts use this Worker URL. The Worker accepts requests from browser-extension origins; opening the endpoint directly in a normal browser tab is expected to return an origin-rejection message. Test transcription from the extension's **YouTube Transcription** control.

A successful live Samplecut + Whisper transcription test is still required before this feature can be considered verified.
