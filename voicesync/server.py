from __future__ import annotations

import os
import tempfile
from pathlib import Path
from urllib.parse import urlparse

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from faster_whisper import WhisperModel
import yt_dlp

MODEL_SIZE = os.getenv("VOICESYNC_MODEL", "small")
DEVICE = os.getenv("VOICESYNC_DEVICE", "cpu")
COMPUTE_TYPE = os.getenv("VOICESYNC_COMPUTE_TYPE", "int8")
MAX_VIDEO_SECONDS = int(os.getenv("VOICESYNC_MAX_VIDEO_SECONDS", "7200"))

app = FastAPI(title="Novita VoiceSync Faster-Whisper")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["POST", "OPTIONS"],
    allow_headers=["*"],
)

model = WhisperModel(MODEL_SIZE, device=DEVICE, compute_type=COMPUTE_TYPE)

class UrlTranscriptionRequest(BaseModel):
    url: str
    language: str | None = "auto"

def validate_youtube_url(url: str) -> str:
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    if parsed.scheme != "https" or not (
        host == "youtube.com" or host.endswith(".youtube.com") or host == "youtu.be"
    ):
        raise HTTPException(status_code=400, detail="Only standard YouTube video URLs are supported.")
    if host == "youtu.be" and not parsed.path.strip("/"):
        raise HTTPException(status_code=400, detail="A YouTube video ID is required.")
    if host != "youtu.be" and parsed.path != "/watch":
        raise HTTPException(status_code=400, detail="Open a single YouTube video, not a playlist or channel.")
    return url

@app.get("/health")
def health():
    return {"ok": True, "engine": "faster-whisper", "model": MODEL_SIZE}

@app.post("/v1/audio/transcriptions/from-url")
def transcribe_youtube(request: UrlTranscriptionRequest):
    url = validate_youtube_url(request.url)
    temp_dir = tempfile.mkdtemp(prefix="novita-voicesync-")
    try:
        options = {
            "format": "bestaudio/best",
            "outtmpl": str(Path(temp_dir) / "source.%(ext)s"),
            "noplaylist": True,
            "quiet": True,
            "no_warnings": True,
            "socket_timeout": 30,
            "max_filesize": 300 * 1024 * 1024,
        }
        cookie_file = os.getenv("VOICESYNC_YTDLP_COOKIES")
        if cookie_file:
            options["cookiefile"] = cookie_file
        try:
            with yt_dlp.YoutubeDL(options) as downloader:
                info = downloader.extract_info(url, download=True)
                duration = float(info.get("duration") or 0)
                if duration and duration > MAX_VIDEO_SECONDS:
                    raise HTTPException(status_code=413, detail=f"Video exceeds the {MAX_VIDEO_SECONDS // 60}-minute VoiceSync limit.")
                downloaded = Path(downloader.prepare_filename(info))
                if not downloaded.exists():
                    candidates = list(Path(temp_dir).glob("source.*"))
                    if not candidates:
                        raise RuntimeError("yt-dlp did not produce an audio file.")
                    downloaded = candidates[0]
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(
                status_code=502,
                detail="Could not retrieve this video's audio. The video may be private, age-restricted, unavailable, or YouTube may require browser cookies. Details: " + str(exc)[:500],
            ) from exc

        segments, detected = model.transcribe(
            str(downloaded),
            language=request.language if request.language and request.language != "auto" else None,
            beam_size=5,
            vad_filter=True,
            word_timestamps=False,
        )
        rows = [
            {"start": float(segment.start), "end": float(segment.end), "text": segment.text.strip()}
            for segment in segments if segment.text and segment.text.strip()
        ]
        return {
            "text": " ".join(row["text"] for row in rows),
            "language": detected.language,
            "segments": rows,
            "duration": duration,
        }
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    finally:
        import shutil
        shutil.rmtree(temp_dir, ignore_errors=True)
