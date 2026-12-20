# Novita Translate Whisper Worker
Samplecut is the primary audio source and Firecrawl is the fallback. Cloudflare Workers AI Whisper transcribes the audio. No email login, credits, microphone, manual audio upload, or browser audio capture.
Before deployment, create the D1 database and apply schema.sql; configure FIRECRAWL_API_KEY and SAMPLECUT_API_KEY if required; set database_id in wrangler.toml; deploy with Wrangler. The Worker limits each IP to five requests per hour and one request per video per ten minutes. Audio is limited to 10 MB and download hosts are allowlisted.
Set the actual deployed workers.dev URL in NOVITA_TRANSCRIPTION_WORKER_URL in each browser background.js before packaging.
