from __future__ import annotations

import os
import tempfile
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from faster_whisper import WhisperModel

MODEL_SIZE = os.getenv("VOICESYNC_MODEL", "small")
DEVICE = os.getenv("VOICESYNC_DEVICE", "cpu")
COMPUTE_TYPE = os.getenv("VOICESYNC_COMPUTE_TYPE", "int8")

app = FastAPI(title="Novita VoiceSync Faster-Whisper")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["POST", "OPTIONS"],
    allow_headers=["*"],
)

model = WhisperModel(MODEL_SIZE, device=DEVICE, compute_type=COMPUTE_TYPE)

@app.get("/health")
def health():
    return {"ok": True, "engine": "faster-whisper", "model": MODEL_SIZE}

@app.post("/v1/audio/transcriptions")
async def transcribe(
    file: UploadFile = File(...),
    language: Optional[str] = Form(default=None),
    response_format: str = Form(default="verbose_json"),
):
    suffix = Path(file.filename or "audio.webm").suffix or ".webm"
    temp_path = None
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as temp:
            temp_path = temp.name
            while chunk := await file.read(1024 * 1024):
                temp.write(chunk)
        segments, info = model.transcribe(
            temp_path,
            language=language or None,
            beam_size=5,
            vad_filter=True,
            word_timestamps=False,
        )
        rows = [
            {"start": float(s.start), "end": float(s.end), "text": s.text.strip()}
            for s in segments if s.text and s.text.strip()
        ]
        return {"text": " ".join(row["text"] for row in rows), "language": info.language, "segments": rows}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    finally:
        if temp_path and os.path.exists(temp_path):
            os.unlink(temp_path)
