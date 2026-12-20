# Novita Translate VoiceSync (pre-generated subtitles)

VoiceSync prepares subtitles **before playback**. It does not capture the currently playing audio, request screen/tab sharing, or use a microphone.

## How it works

1. Open a single YouTube video. It can remain paused.
2. Click **Generate subtitles** in the YouTube player.
3. The extension sends the video URL to the local VoiceSync service.
4. The service retrieves the video's available audio track with yt-dlp and transcribes it locally with Faster-Whisper.
5. The extension translates the timestamped segments with the selected Novita engine (MyMemory, Google Translate, or Mozhi).
6. When preparation finishes, the video is positioned at the beginning. Press Play and the generated bilingual subtitles appear in sync.

This does not use getDisplayMedia, the browser share picker, tab capture, microphone access, or live recording.

## Start the local service (Windows)

Python 3.10+ is recommended.

```powershell
cd voicesync
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
uvicorn server:app --host 127.0.0.1 --port 8000
```

Check `http://127.0.0.1:8000/health`. The first run downloads the Faster-Whisper model. Default: `small`, CPU, `int8`.

## YouTube retrieval limitations

- The service retrieves only the audio track needed for transcription; it does not play or capture system audio.
- It works only for videos that yt-dlp can access. Private, restricted, unavailable, or some age-restricted videos may fail.
- For videos requiring your logged-in session, you may configure `VOICESYNC_YTDLP_COOKIES` to point to a Netscape-format cookies file. Keep that file private and never commit it.
- The default maximum video duration is 120 minutes (`VOICESYNC_MAX_VIDEO_SECONDS` can change it).
- Respect YouTube's terms and the rights of the video owner.

## Scope

- Chrome and Edge only.
- VoiceSync remains separate from **Find lyrics independently** and existing YouTube caption extraction.
- This feature transcribes speech/audio; it is not lyric database matching or dubbing.
- Audio retrieval and transcription run locally on your computer.
