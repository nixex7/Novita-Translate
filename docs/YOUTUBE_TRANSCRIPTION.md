# YouTube Transcription

The independent **YouTube Transcription** button follows this flow:

**YouTube video → Samplecut → optional Firecrawl audio-extraction fallback → Cloudflare Workers AI Whisper → Groq `whisper-large-v3` secondary transcription fallback (optional) → timestamped transcript → selected Novita translation engine.**

Cloudflare Workers AI remains the primary transcriber. Groq is attempted only when the Cloudflare transcription fails or returns no transcript, and only when the Worker secret `GROQ_API_KEY` is configured. Groq receives audio from the existing extractor chain; it does not download or extract YouTube audio.

The original transcript is preserved alongside translated segments. The feature is separate from the regular subtitle translator and **Find lyrics independently**.

No email login, D1 database, custom credits, OCR, microphone, tab capture, or manual audio upload is required. Cloudflare setup needs a Worker with the Workers AI binding named `AI`. To enable Groq as the secondary transcriber, add `GROQ_API_KEY` as a Worker secret. Firecrawl remains optional and requires its own API key only when that audio-extraction fallback is wanted.

## Deployed Worker

The current Worker endpoint is:

`https://novita-translate-whisper.xacknarog.workers.dev/v1/transcribe/youtube`

The Chrome, Edge, and Firefox background scripts use this Worker URL. The Worker accepts requests from browser-extension origins; opening the endpoint directly in a normal browser tab is expected to return an origin-rejection message. Test transcription from the extension's **YouTube Transcription** control.

A successful live end-to-end test is still required before this feature can be considered verified.
