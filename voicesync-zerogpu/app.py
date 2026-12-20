from __future__ import annotations

import os
import shutil
import tempfile
from pathlib import Path
from urllib.parse import urlparse

import spaces
import torch
import gradio as gr
import yt_dlp
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from transformers import pipeline

MODEL_ID = os.getenv("VOICESYNC_MODEL", "openai/whisper-small")
MAX_VIDEO_SECONDS = int(os.getenv("VOICESYNC_MAX_VIDEO_SECONDS", "3600"))

# ZeroGPU provides CUDA emulation during startup so the model can be placed on CUDA here.
asr = pipeline(
    "automatic-speech-recognition",
    model=MODEL_ID,
    torch_dtype=torch.float16,
    device="cuda",
)

@spaces.GPU(duration=300)
def transcribe_audio_file(audio_path: str, language: str = "auto"):
    kwargs = {"return_timestamps": "chunk", "chunk_length_s": 30, "stride_length_s": (5, 5)}
    if language and language != "auto":
        kwargs["generate_kwargs"] = {"language": language}
    result = asr(audio_path, **kwargs)
    chunks = result.get("chunks") or []
    rows = []
    for chunk in chunks:
        stamp = chunk.get("timestamp") or (0.0, 0.0)
        start = float(stamp[0] or 0.0)
        end = float(stamp[1] or start)
        text = str(chunk.get("text") or "").strip()
        if text:
            rows.append({"start": start, "end": end, "text": text})
    return {"text": str(result.get("text") or "").strip(), "segments": rows}

def validate_youtube_url(url: str) -> str:
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    if parsed.scheme != "https" or not (host == "youtube.com" or host.endswith(".youtube.com") or host == "youtu.be"):
        raise HTTPException(status_code=400, detail="Only HTTPS YouTube video URLs are supported.")
    if host == "youtu.be":
        if not parsed.path.strip("/"):
            raise HTTPException(status_code=400, detail="A YouTube video ID is required.")
    elif parsed.path != "/watch":
        raise HTTPException(status_code=400, detail="Open one YouTube video, not a playlist or channel.")
    return url

def download_audio(url: str, folder: str):
    options = {
        "format": "bestaudio/best",
        "outtmpl": str(Path(folder) / "audio.%(ext)s"),
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
        "socket_timeout": 30,
        "max_filesize": 300 * 1024 * 1024,
    }
    with yt_dlp.YoutubeDL(options) as downloader:
        info = downloader.extract_info(url, download=True)
        duration = float(info.get("duration") or 0)
        if duration and duration > MAX_VIDEO_SECONDS:
            raise HTTPException(status_code=413, detail=f"Video exceeds {MAX_VIDEO_SECONDS // 60} minutes.")
        path = Path(downloader.prepare_filename(info))
        if not path.exists():
            matches = list(Path(folder).glob("audio.*"))
            if not matches:
                raise RuntimeError("yt-dlp did not create an audio file.")
            path = matches[0]
        return path, duration

app = FastAPI(title="Novita VoiceSync ZeroGPU")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type"],
)

class TranscriptionRequest(BaseModel):
    url: str
    language: str | None = "auto"

@app.get("/health")
def health():
    return {"ok": True, "engine": "transformers-whisper", "model": MODEL_ID, "hardware": "zerogpu"}

@app.post("/v1/audio/transcriptions/from-url")
def transcribe_from_url(request: TranscriptionRequest):
    url = validate_youtube_url(request.url)
    folder = tempfile.mkdtemp(prefix="novita-voicesync-")
    try:
        try:
            audio_path, duration = download_audio(url, folder)
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(status_code=502, detail="Could not retrieve this video's audio: " + str(exc)[:350]) from exc
        try:
            result = transcribe_audio_file(str(audio_path), request.language or "auto")
        except Exception as exc:
            raise HTTPException(status_code=503, detail="ZeroGPU transcription failed or its quota/runtime limit was reached: " + str(exc)[:350]) from exc
        return {
            "text": result["text"],
            "language": request.language if request.language != "auto" else "auto",
            "segments": result["segments"],
            "duration": duration,
        }
    finally:
        shutil.rmtree(folder, ignore_errors=True)

def demo_transcribe(url: str, language: str):
    url = validate_youtube_url(url)
    folder = tempfile.mkdtemp(prefix="novita-voicesync-demo-")
    try:
        audio_path, _ = download_audio(url, folder)
        result = transcribe_audio_file(str(audio_path), language or "auto")
        return result["text"]
    finally:
        shutil.rmtree(folder, ignore_errors=True)

demo = gr.Interface(
    fn=demo_transcribe,
    inputs=[gr.Textbox(label="YouTube video URL"), gr.Textbox(label="Language (auto or e.g. ja, ko, es)", value="auto")],
    outputs=gr.Textbox(label="Transcription"),
    title="Novita VoiceSync",
    description="Generate a timestamped transcription for Novita Translate. API endpoint: /v1/audio/transcriptions/from-url",
)

app = gr.mount_gradio_app(app, demo, path="/")
