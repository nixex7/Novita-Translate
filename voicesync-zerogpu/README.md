---
title: Novita VoiceSync
emoji: 🎧
colorFrom: blue
colorTo: indigo
sdk: gradio
app_file: app.py
python_version: "3.12"
startup_duration_timeout: 30m
pinned: false
---

# Novita VoiceSync — ZeroGPU

Gradio Space exposing a timestamped YouTube transcription API for Novita Translate.

## API
- Health: `GET /health`
- Transcription: `POST /v1/audio/transcriptions/from-url`
- JSON body: `{"url":"https://www.youtube.com/watch?v=VIDEO_ID","language":"auto"}`

The API downloads audio from a publicly accessible YouTube video with yt-dlp and transcribes it using Transformers Whisper on Hugging Face ZeroGPU. The extension performs translation with its selected Novita engine.

## Limits
ZeroGPU availability and daily quotas are controlled by Hugging Face and may change. Transcription can take time; long videos may exceed a request's GPU allocation. Private, age-restricted, region-restricted, or unavailable videos may fail. This is a public endpoint; only process content you have permission to use.
