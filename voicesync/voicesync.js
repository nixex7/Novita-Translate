(() => {
  'use strict';
  if (window.__NOVITA_VOICESYNC__) return;
  window.__NOVITA_VOICESYNC__ = true;

  const API = 'http://127.0.0.1:8000/v1/audio/transcriptions/from-url';
  const browserApi = globalThis.chrome || globalThis.browser;
  let segments = [], overlay = null, status = null, button = null, timer = null;
  let activeVideoId = null, generating = false;

  const video = () => document.querySelector('.html5-video-player video');
  const videoId = () => new URL(location.href).searchParams.get('v');
  const currentTime = () => video()?.currentTime ?? 0;

  function say(message) { if (status) status.textContent = message; }

  function mount() {
    const player = document.querySelector('.html5-video-player');
    if (!player || document.getElementById('novita-voicesync')) return;
    const panel = document.createElement('section');
    panel.id = 'novita-voicesync';
    panel.style.cssText = 'position:absolute;z-index:100;left:12px;top:12px;display:flex;gap:7px;align-items:center;flex-wrap:wrap;max-width:min(460px,calc(100% - 24px));padding:8px;border-radius:10px;background:#101827e8;color:white;font:12px Arial,sans-serif';
    button = document.createElement('button');
    button.textContent = 'Generate subtitles';
    button.style.cssText = 'border:0;border-radius:7px;padding:8px 11px;background:#315b9b;color:white;font-weight:600;cursor:pointer';
    button.addEventListener('click', generate);
    status = document.createElement('span');
    status.textContent = 'Prepare translated subtitles before playback';
    panel.append(button, status);
    player.append(panel);

    overlay = document.createElement('div');
    overlay.id = 'novita-voicesync-caption';
    overlay.style.cssText = 'display:none;position:absolute;z-index:99;left:7%;right:7%;bottom:11%;text-align:center;pointer-events:none;font:600 clamp(17px,2.2vw,30px)/1.35 Arial;color:white;text-shadow:0 2px 4px #000';
    const inner = document.createElement('span');
    inner.style.cssText = 'display:inline-block;padding:7px 13px;background:#000d;border-radius:5px;white-space:pre-line';
    overlay.append(inner);
    player.append(overlay);
    if (timer) clearInterval(timer);
    timer = setInterval(renderAtCurrentTime, 120);
  }

  async function generate() {
    if (generating) return;
    const id = videoId();
    if (!id) { say('Open a YouTube video first.'); return; }
    const url = 'https://www.youtube.com/watch?v=' + encodeURIComponent(id);
    generating = true;
    button.disabled = true;
    button.textContent = 'Preparing…';
    say('Downloading the video audio locally and generating timestamps…');
    try {
      const settings = await browserApi.storage.sync.get({sourceLanguage:'auto',engine:'mymemory'});
      const engine = ['mymemory','google','mozhi'].includes(settings.engine) ? settings.engine : 'mymemory';
      const response = await fetch(API, {
        method: 'POST',
        headers: {'Content-Type':'application/json'},
        body: JSON.stringify({url, language: settings.sourceLanguage || 'auto'})
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.detail || 'Local VoiceSync service failed (HTTP ' + response.status + ').');
      if (id !== videoId()) throw new Error('The YouTube video changed while subtitles were being prepared.');
      const rows = Array.isArray(result.segments) ? result.segments : [];
      if (!rows.length) throw new Error('No speech or lyrics were detected in this video.');
      const translated = [];
      for (const row of rows) {
        const original = String(row.text || '').trim();
        if (!original) continue;
        let translation = original;
        try {
          const answer = await browserApi.runtime.sendMessage({type:'YTST_TRANSLATE',payload:{
            text:original, engine, sourceLanguage:result.language || settings.sourceLanguage || 'auto', targetLanguage:'en'
          }});
          if (answer?.ok && answer.translation) translation = answer.translation;
        } catch (error) { console.warn('[VoiceSync] Translation failed:', error); }
        translated.push({start:Number(row.start)||0,end:Number(row.end)||0,original,translation});
        say('Translating subtitles… ' + translated.length + '/' + rows.length);
      }
      segments = translated;
      activeVideoId = id;
      video()?.pause();
      video().currentTime = 0;
      say('Ready · ' + segments.length + ' subtitle lines. Press Play.');
      renderAtCurrentTime();
    } catch (error) {
      say(error?.message || 'Could not prepare subtitles.');
    } finally {
      generating = false;
      if (button) { button.disabled = false; button.textContent = 'Generate subtitles'; }
    }
  }

  function renderAtCurrentTime() {
    if (!overlay) return;
    if (activeVideoId !== videoId()) { overlay.style.display = 'none'; return; }
    const t = currentTime();
    const line = segments.find(s => t >= s.start && t <= s.end);
    if (!line) { overlay.style.display = 'none'; return; }
    const inner = overlay.firstElementChild;
    inner.textContent = line.original + '\n' + line.translation;
    overlay.style.display = 'block';
  }

  const observer = new MutationObserver(() => mount());
  observer.observe(document.documentElement, {childList:true,subtree:true});
  mount();
  window.addEventListener('yt-navigate-finish', () => {
    segments = []; activeVideoId = null;
    if (overlay) overlay.style.display = 'none';
    say('Prepare translated subtitles before playback');
  });
  window.addEventListener('pagehide', () => { if (timer) clearInterval(timer); });
})();