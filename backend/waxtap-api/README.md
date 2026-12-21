# Novita Translate — WaxTap HTTP adapter

This small authenticated HTTP service exposes the WaxTap Go library to the Cloudflare Whisper Worker. It is the fourth extractor in Novita's fallback order.

## API

- `GET /health` — health check.
- `POST /v1/audio` — extract a public YouTube video and return MP3 bytes.

Request:

```json
{
  "url": "https://www.youtube.com/watch?v=VIDEO_ID",
  "format": "mp3"
}
```

Authentication:

```http
Authorization: Bearer YOUR_WAXTAP_API_KEY
```

The adapter only accepts HTTPS YouTube watch URLs and youtu.be video URLs. It rejects playlists, arbitrary hosts, and formats other than MP3. Each request has a seven-minute extraction deadline and uses a temporary directory that is removed after the response.

## Deploy with Docker

Build and run:

```sh
docker build -t novita-waxtap-api backend/waxtap-api
docker run --rm -p 8080:8080 \
  -e WAXTAP_API_KEY='use-a-long-random-secret' \
  -e PORT=8080 \
  novita-waxtap-api
```

Deploy the image to a host that supports Docker and HTTPS. Then configure these Cloudflare Worker secrets:

- `WAXTAP_API_URL`: public HTTPS base URL of this service.
- `WAXTAP_API_KEY`: the same secret configured in the container.

The adapter uses WaxTap's Go API and FFmpeg for MP3 output. It targets public videos; private, age-restricted, and login-gated videos are expected failures. Use only for content you are authorized to process and comply with applicable service terms.
