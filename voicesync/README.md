# Novita Translate VoiceSync (Faster-Whisper local service)

VoiceSync is a separate, explicitly user-started audio transcription workflow. It does not replace Find lyrics independently, YouTube caption extraction, or the existing translation flow.

## What it does

1. On YouTube, click **Start VoiceSync**.
2. In the browser's share dialog, select the current YouTube tab and enable **Share tab audio**.
3. The extension records only the shared tab audio while VoiceSync is active. Click **Stop VoiceSync** to stop.
4. Audio is sent in short chunks to a Faster-Whisper service running on your own computer.
5. Returned timestamped segments are translated through the selected existing Novita engine (MyMemory, Google Translate, or Mozhi) and displayed against the YouTube player's current time.

The browser may not expose tab audio in every browser/version. If the share dialog does not offer tab audio, VoiceSync reports that condition rather than silently recording microphone audio.

## Start the local transcription service

Python 3.10+ is recommended.

```bash
cd voicesync
python -m venv .venv
# Windows:
.venv\\Scripts\\activate
# macOS/Linux:
source .venv/bin/activate
pip install -r requirements.txt
uvicorn server:app --host 127.0.0.1 --port 8000
```

The first run downloads the selected Faster-Whisper model. Default model: `small`, CPU with `int8`. For a faster computer/GPU, set `VOICESYNC_MODEL`, `VOICESYNC_DEVICE`, and `VOICESYNC_COMPUTE_TYPE` before starting the server. Check `http://127.0.0.1:8000/health`.

## Privacy and limitations

- Audio is processed by the local service at `127.0.0.1`; this implementation does not upload it to a hosted transcription provider.
- The browser asks you to choose and share the tab. No background capture or microphone fallback is used.
- Browser tab-audio sharing support differs. Validate Chrome, Edge, and Firefox separately before distributing browser ZIPs.
- Timestamp alignment uses the video playback position when each audio chunk is captured plus Whisper's timestamps. Seeking during an active capture can affect alignment; stop and restart VoiceSync after seeking.
- This is transcription of audio, not lyric database matching and not dubbing.
