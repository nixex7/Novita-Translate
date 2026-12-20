(() => {
  'use strict';
  if (window.__NOVITA_VOICESYNC__) return;
  window.__NOVITA_VOICESYNC__ = true;

  const API = 'http://127.0.0.1:8000/v1/audio/transcriptions';
  let stream = null, recorder = null, active = false, processing = false;
  let captureVideoStart = 0, nextChunkVideoStart = 0, chunkIndex = 0, sourceLanguage = 'auto', engine = 'mymemory';
  let segments = [], overlay = null, status = null, button = null, timer = null, rotateTimer = null, transcriptionQueue = Promise.resolve();
  const video = () => document.querySelector('.html5-video-player video');
  const browserApi = globalThis.chrome || globalThis.browser;

  function mount() {
    const player = document.querySelector('.html5-video-player');
    if (!player || document.getElementById('novita-voicesync')) return;
    const panel = document.createElement('section');
    panel.id = 'novita-voicesync';
    panel.style.cssText = 'position:absolute;z-index:100;left:12px;top:12px;display:flex;gap:7px;align-items:center;flex-wrap:wrap;max-width:min(420px,calc(100% - 24px));padding:8px;border-radius:10px;background:#101827e8;color:white;font:12px Arial,sans-serif';
    button = document.createElement('button');
    button.textContent = 'Start VoiceSync';
    button.style.cssText = 'border:0;border-radius:7px;padding:8px 11px;background:#315b9b;color:white;font-weight:600;cursor:pointer';
    button.addEventListener('click', () => active ? stop('VoiceSync stopped') : start());
    status = document.createElement('span');
    status.textContent = 'Whisper transcription · user-controlled capture';
    panel.append(button, status);
    player.append(panel);

    overlay = document.createElement('div');
    overlay.id = 'novita-voicesync-caption';
    overlay.style.cssText = 'display:none;position:absolute;z-index:99;left:7%;right:7%;bottom:11%;text-align:center;pointer-events:none;font:600 clamp(17px,2.2vw,30px)/1.35 Arial;color:white;text-shadow:0 2px 4px #000';
    const inner = document.createElement('span');
    inner.style.cssText = 'display:inline-block;padding:7px 13px;background:#000d;border-radius:5px;white-space:pre-line';
    overlay.append(inner);
    player.append(overlay);
  }

  function say(message) { if (status) status.textContent = message; }

  async function start() {
    if (!navigator.mediaDevices?.getDisplayMedia || !window.MediaRecorder) {
      say('This browser does not support tab-audio capture in this setup.');
      return;
    }
    try {
      say('Choose this YouTube tab and enable Share tab audio.');
      const capturePromise = navigator.mediaDevices.getDisplayMedia({video:true,audio:true});
      const settingsPromise = browserApi.storage.sync.get({sourceLanguage:'auto',engine:'mymemory'});
      stream = await capturePromise;
      const settings = await settingsPromise;
      sourceLanguage = settings.sourceLanguage || 'auto';
      engine = ['mymemory','google','mozhi'].includes(settings.engine) ? settings.engine : 'mymemory';
      const audioTracks = stream.getAudioTracks();
      if (!audioTracks.length) {
        stream.getTracks().forEach(t => t.stop());
        stream = null;
        say('No shared audio detected. Share the YouTube tab with its audio enabled.');
        return;
      }
      stream.getVideoTracks().forEach(t => t.stop());
      stream.getVideoTracks().forEach(t => stream.removeTrack(t));
      captureVideoStart = video()?.currentTime || 0;
      nextChunkVideoStart = captureVideoStart;
      chunkIndex = 0; segments = []; active = true;
      button.textContent = 'Stop VoiceSync';
      const audioOnly = new MediaStream(audioTracks);
      startRecorder(audioOnly);
      timer = setInterval(renderAtCurrentTime, 150);
      audioTracks[0].addEventListener('ended', () => stop('Shared tab audio ended.'));
      say('Listening to shared tab audio. Click Stop VoiceSync to finish.');
    } catch (error) {
      stop(error?.name === 'NotAllowedError' ? 'Capture cancelled. Nothing was recorded.' : (error?.message || 'Could not start capture.'));
    }
  }

  function startRecorder(audioOnly) {
    if (!active) return;
    const chunkOffset = video()?.currentTime || nextChunkVideoStart;
    recorder = new MediaRecorder(audioOnly, {mimeType: MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/webm'});
    const currentRecorder = recorder;
    currentRecorder.addEventListener('dataavailable', event => {
      if (!event.data?.size) return;
      const index = chunkIndex++;
      transcriptionQueue = transcriptionQueue.then(() => transcribeChunk(event.data, index, chunkOffset));
    });
    currentRecorder.addEventListener('error', () => stop('Audio recording failed.'));
    currentRecorder.addEventListener('stop', () => {
      nextChunkVideoStart = video()?.currentTime || chunkOffset;
      if (active) startRecorder(audioOnly);
    }, {once:true});
    currentRecorder.start();
    if (rotateTimer) clearTimeout(rotateTimer);
    rotateTimer = setTimeout(() => {
      if (active && currentRecorder.state === 'recording') currentRecorder.stop();
    }, 12000);
  }

  async function transcribeChunk(blob, index, videoOffset) {
    processing = true;
    try {
      const data = new FormData();
      data.append('file', blob, `voicesync-${index}.webm`);
      data.append('language', sourceLanguage === 'auto' ? '' : sourceLanguage);
      data.append('response_format', 'verbose_json');
      const response = await fetch(API, {method:'POST', body:data});
      if (!response.ok) throw new Error(`Faster-Whisper service returned HTTP ${response.status}`);
      const result = await response.json();
      const rows = Array.isArray(result.segments) ? result.segments : [];
      for (const row of rows) {
        const original = String(row.text || '').trim();
        if (!original) continue;
        let translated = original;
        try {
          const answer = await browserApi.runtime.sendMessage({type:'YTST_TRANSLATE',payload:{text:original,engine,sourceLanguage:result.language || sourceLanguage,targetLanguage:'en'}});
          if (answer?.ok && answer.translation) translated = answer.translation;
        } catch (e) { console.warn('[VoiceSync] Translation failed:', e); }
        segments.push({start:videoOffset + Number(row.start || 0),end:videoOffset + Number(row.end || row.start || 0) + .15,original,translated});
      }
      segments.sort((a,b)=>a.start-b.start);
      say(`VoiceSync · ${segments.length} timestamped lines · ${engine}`);
    } catch (error) {
      say(error?.message || 'Transcription failed. Check the local Faster-Whisper service.');
    } finally { processing = false; }
  }

  function renderAtCurrentTime() {
    const t = video()?.currentTime;
    const inner = overlay?.firstElementChild;
    if (!Number.isFinite(t) || !inner) return;
    const line = segments.find(s => t >= s.start && t <= s.end);
    if (!line) { overlay.style.display = 'none'; return; }
    inner.textContent = line.original + '\\n' + line.translated;
    overlay.style.display = 'block';
  }

  function stop(message) {
    active = false;
    if (timer) clearInterval(timer);
    if (rotateTimer) clearTimeout(rotateTimer);
    timer = null;
    rotateTimer = null;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    }
    recorder = null;
    if (stream) stream.getTracks().forEach(t => t.stop());
    stream = null;
    if (button) button.textContent = 'Start VoiceSync';
    if (overlay) overlay.style.display = 'none';
    say(message || 'VoiceSync stopped.');
  }

  const observer = new MutationObserver(() => mount());
  observer.observe(document.documentElement, {childList:true,subtree:true});
  mount();
  window.addEventListener('pagehide', () => stop('VoiceSync stopped when leaving the video.'));
})();