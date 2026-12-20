# YouTube Transcription

The independent **YouTube Transcription** button follows this flow:

**YouTube video → Samplecut → optional Firecrawl fallback → Cloudflare Workers AI Whisper → timestamped transcript → selected Novita translation engine.**

The original transcript is preserved alongside translated segments. The feature is separate from the regular subtitle translator and **Find lyrics independently**.

No email login, D1 database, custom credits, OCR, microphone, tab capture, or manual audio upload is required. Cloudflare setup only needs a Worker with the Workers AI binding named `AI`. Firecrawl is optional and requires its API key only when that fallback is wanted.

The Worker is not deployed automatically by this repository change; its URL must be configured in each browser package after deployment.
