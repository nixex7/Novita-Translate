FROM python:3.11-slim

ENV PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    VOICESYNC_MODEL=base \
    VOICESYNC_DEVICE=cpu \
    VOICESYNC_COMPUTE_TYPE=int8 \
    VOICESYNC_MAX_VIDEO_SECONDS=3600

WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
EXPOSE 7860
CMD ["uvicorn", "voicesync.server:app", "--host", "0.0.0.0", "--port", "7860"]
