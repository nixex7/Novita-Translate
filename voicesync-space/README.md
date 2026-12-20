---
title: Novita VoiceSync
emoji: 🎧
colorFrom: blue
colorTo: indigo
sdk: docker
app_port: 7860
pinned: false
---

# Novita VoiceSync

Remote timestamped transcription service for Novita Translate, powered by Faster-Whisper.

## API
- Health: `GET /health`
- Transcription: `POST /v1/audio/transcriptions/from-url`

Request JSON:
```json
{"url":"https://www.youtube.com/watch?v=VIDEO_ID","language":"auto"}
```

The response includes detected language and timestamped segments. The Novita Translate extension performs translation using its selected engine.

## Runtime and limitations
The default container uses CPU, the `base` model, and a 60-minute video limit. Initial startup downloads the model and may take several minutes. CPU transcription can be slow. Private, age-restricted, region-restricted, or unavailable videos may fail.

This is a public API. Do not submit private video URLs or content you do not have permission to process. Public hosting is subject to Hugging Face resource limits and possible costs.
