(() => {
  'use strict';

  if (window.__YT_SUBTITLE_TRANSLATOR_LOADED__) return;
  window.__YT_SUBTITLE_TRANSLATOR_LOADED__ = true;

  const TARGET_LANGUAGE = 'en';
  const CACHE_LIMIT = 300;
  const cache = new Map();
  let enabled = true;
  let active = false;
  let busy = false;
  let detector = null;
  let sourceLanguage = 'auto';
  let engine = 'mymemory';
  let lastCaption = '';
  let pendingCaption = '';
  let debounceTimer = null;
  let observer = null;
  let observedCaptionRoot = null;
  let navigationTimer = null;
  let player = null;
  let widget = null;
  let startButton = null;
  let statusNode = null;
  let captionNode = null;
  let captionTextNode = null;
  let captionOriginalNode = null;
  let timedTrack = [];
  let lyricTrack = [];
  let lyricMode = false;
  let timedTrackIndex = -1;
  let timedTrackTimer = null;
  let timedTrackLast = '';
  let videoElement = null;
  let lastVideoId = getVideoId();
  let lyricSourceLanguage = 'auto';
  let controlsHidden = false;

  function getVideoId() {
    try { return new URL(location.href).searchParams.get('v') || ''; }
    catch { return ''; }
  }

  function setStatus(message) {
    if (statusNode) statusNode.textContent = message;
  }

  function ensureUi() {
    const currentPlayer = document.querySelector('.html5-video-player');
    if (!currentPlayer) return false;
    if (player === currentPlayer && widget?.isConnected) return true;

    cleanupUi();
    player = currentPlayer;
    widget = document.createElement('div');
    widget.className = 'ytsub-widget';

    startButton = document.createElement('button');
    startButton.className = 'ytsub-start';
    startButton.type = 'button';
    startButton.textContent = active ? 'Stop translation' : 'Start translation';
    startButton.addEventListener('click', onToggleTranslation);

    statusNode = document.createElement('span');
    statusNode.className = 'ytsub-status';
    statusNode.textContent = 'Captions: turn on CC';
    const lyricsButton = document.createElement('button');
    lyricsButton.className = 'ytsub-start';
    lyricsButton.type = 'button';
    lyricsButton.textContent = 'Find lyrics independently';
    lyricsButton.addEventListener('click', findLyricsIndependently);
    const transcriptionButton = document.createElement('button');
    transcriptionButton.className = 'ytsub-start';
    transcriptionButton.type = 'button';
    transcriptionButton.textContent = 'YouTube Transcription';
    transcriptionButton.addEventListener('click', transcribeCurrentVideo);

    const googleLyricsLink = document.createElement('a');
    googleLyricsLink.className = 'ytsub-start';
    googleLyricsLink.href = googleLyricsSearchUrl();
    googleLyricsLink.target = '_blank';
    googleLyricsLink.rel = 'noopener noreferrer';
    googleLyricsLink.textContent = 'Search Lyrics on Google';
    googleLyricsLink.title = 'Search Google for the current YouTube video title followed by lyrics';
    googleLyricsLink.addEventListener('click', () => {
      googleLyricsLink.href = googleLyricsSearchUrl();
    });

    const controlsToggle = document.createElement('button');
    controlsToggle.className = 'ytsub-controls-toggle';
    controlsToggle.type = 'button';
    controlsToggle.textContent = '🎵︎';
    controlsToggle.setAttribute('aria-label', controlsHidden ? 'Show video controls' : 'Hide video controls');
    controlsToggle.setAttribute('aria-expanded', String(!controlsHidden));
    controlsToggle.title = controlsHidden ? 'Show video controls' : 'Toggle video controls';
    controlsToggle.addEventListener('click', () => {
      controlsHidden = !controlsHidden;
      buttonGroup.hidden = controlsHidden;
      controlsToggle.textContent = '🎵︎';
      controlsToggle.setAttribute('aria-label', controlsHidden ? 'Show video controls' : 'Hide video controls');
      controlsToggle.setAttribute('aria-expanded', String(!controlsHidden));
      controlsToggle.title = controlsHidden ? 'Show the four video controls' : 'Hide the four video controls';
      widget.classList.toggle('ytsub-controls-collapsed', controlsHidden);
    });

    const buttonGroup = document.createElement('div');
    buttonGroup.className = 'ytsub-button-group';
    buttonGroup.hidden = controlsHidden;
    buttonGroup.append(startButton, lyricsButton, googleLyricsLink, transcriptionButton);
    widget.classList.toggle('ytsub-controls-collapsed', controlsHidden);
    widget.append(controlsToggle, buttonGroup);
    widget.append(statusNode);
    player.append(widget);

    captionNode = document.createElement('div');
    captionNode.className = 'ytsub-caption';
    captionOriginalNode = document.createElement('small');
    captionOriginalNode.className = 'ytsub-caption-original';
    captionTextNode = document.createElement('span');
    captionTextNode.className = 'ytsub-caption-text';
    captionNode.append(captionOriginalNode, captionTextNode);
    player.append(captionNode);

    videoElement = currentPlayer.querySelector('video');
    if (active) player.classList.add('ytsub-translating');
    return true;
  }


  async function transcribeCurrentVideo() {
    const button = widget?.querySelectorAll('button.ytsub-start')[2];
    if (!button) return;
    let panel = widget.querySelector('.novita-transcription-panel');
    if (!panel) {
      panel = document.createElement('section');
      panel.className = 'novita-transcription-panel';
      panel.innerHTML = '<strong>YouTube Transcription · Whisper</strong><p class="novita-transcription-status">Ready.</p><div class="novita-transcription-results"></div>';
      widget.append(panel);
    }
    const status = panel.querySelector('.novita-transcription-status');
    const results = panel.querySelector('.novita-transcription-results');
    const videoId = getVideoId();
    if (!videoId) { panel.hidden = false; status.textContent = 'Open a YouTube video first.'; return; }
    panel.hidden = false; results.replaceChildren(); button.disabled = true;
    status.textContent = 'Extracting audio with Samplecut… Firecrawl is the automatic fallback.';
    try {
      const result = await chrome.runtime.sendMessage({type:'YTST_TRANSCRIBE_YOUTUBE', videoId});
      if (videoId !== getVideoId()) return;
      if (!result?.ok) throw new Error(result?.error || 'Transcription failed.');
      const usableSegments = (Array.isArray(result.segments) ? result.segments : [])
        .map(segment => ({
          start: Number(segment.start),
          end: Number(segment.end),
          text: String(segment.text || '').trim(),
          translatedText: '',
          translationError: ''
        }))
        .filter(segment => Number.isFinite(segment.start) && Number.isFinite(segment.end)
          && segment.end > segment.start && segment.text);

      // Detect the transcription language before sending anything to MyMemory.
      // MyMemory does not support "auto" as a source language; treating it as
      // English caused Chinese/Japanese captions to be returned unchanged.
      let transcriptionSourceLanguage = sourceLanguage || 'auto';
      if (transcriptionSourceLanguage === 'auto' && usableSegments.length) {
        const sample = usableSegments.slice(0, 12).map(segment => segment.text).join(' ');
        try { transcriptionSourceLanguage = await detectSource(sample); }
        catch { transcriptionSourceLanguage = inferLyricLanguageFromText(sample) || 'auto'; }
      }
      if (engine === 'mymemory' && transcriptionSourceLanguage === 'auto' && usableSegments.length) {
        throw new Error('Whisper transcribed the video, but the source language could not be detected. Choose the original language in Novita Translate settings, then run YouTube Transcription again.');
      }

      if (usableSegments.length) {
        status.textContent = 'Transcription complete · detecting language and translating ' + usableSegments.length + ' segments with ' + engine + '…';
        let cursor = 0;
        async function translateBatch() {
          while (cursor < usableSegments.length) {
            const index = cursor++;
            const segment = usableSegments[index];
            try {
              const translated = await chrome.runtime.sendMessage({
                type: 'YTST_TRANSLATE',
                payload: { text: segment.text, engine, sourceLanguage: transcriptionSourceLanguage, targetLanguage: 'en' }
              });
              if (!translated?.ok || !translated.translation) throw new Error(translated?.error || 'No translation returned.');
              segment.translatedText = translated.translation;
            } catch (error) {
              segment.translationError = error?.message || 'Translation failed.';
            }
          }
        }
        await Promise.all(Array.from({length: Math.min(3, usableSegments.length)}, translateBatch));
      }
      const translationFailures = usableSegments.filter(segment => !segment.translatedText).length;
      status.textContent = 'Cloudflare Whisper · ' + result.audioSource + ' · ' + usableSegments.length + ' timestamped segments · ' + result.engine
        + (usableSegments.length ? ' · source: ' + transcriptionSourceLanguage : '')
        + (translationFailures ? ' · ' + translationFailures + ' translation(s) failed; original text is retained.' : ' · all segments translated to English');
      if (usableSegments.length) {
        timedTrack = usableSegments;
        timedTrackIndex = -1;
        timedTrackLast = '';
        lyricSourceLanguage = sourceLanguage || 'auto';
        active = true;
        videoElement = player?.querySelector('video');
        if (startButton) startButton.textContent = 'Stop translation';
        if (timedTrackTimer) clearInterval(timedTrackTimer);
        timedTrackTimer = setInterval(updateTimedTrack, 180);
        updateTimedTrack();
        status.textContent += ' · Subtitles are now synchronized over the video.';
      } else {
        status.textContent += ' · Whisper returned no usable timestamps; the transcript is listed below but cannot be synchronized over the video.';
      }
      const fragment = document.createDocumentFragment();
      for (const segment of usableSegments) {
        const row = document.createElement('div'); row.className = 'novita-transcription-line';
        const jump = document.createElement('button'); jump.type = 'button'; jump.className = 'novita-transcription-time';
        const sec = Math.max(0, Number(segment.start)||0), h=Math.floor(sec/3600), m=Math.floor(sec%3600/60), ss=Math.floor(sec%60);
        jump.textContent = h ? h+':'+String(m).padStart(2,'0')+':'+String(ss).padStart(2,'0') : m+':'+String(ss).padStart(2,'0');
        jump.addEventListener('click', () => { const v=document.querySelector('.html5-video-player video'); if(v){v.currentTime=sec;v.play().catch(()=>{});} });
        const words=document.createElement('div'); words.className='novita-transcription-words';
        const translated=document.createElement('strong'); translated.textContent=segment.translatedText||segment.text;
        const original=document.createElement('small'); original.textContent=segment.text;
        words.append(translated,original); row.append(jump,words); fragment.append(row);
      }
      results.append(fragment);
    } catch(error) { status.textContent=error?.message||'Transcription failed.'; }
    finally { button.disabled=false; }
  }

  function cleanupUi() {
    if (player) player.classList.remove('ytsub-translating');
    widget?.remove();
    if (timedTrackTimer) clearInterval(timedTrackTimer);
    timedTrackTimer = null; timedTrack = []; lyricTrack = []; lyricMode = false; timedTrackIndex = -1; videoElement = null;
    captionNode?.remove();
    widget = startButton = statusNode = captionNode = captionTextNode = captionOriginalNode = null;
    player = null;
  }


  function getPlayerResponse() {
    try {
      if (window.ytInitialPlayerResponse) return window.ytInitialPlayerResponse;
      const scripts = Array.from(document.scripts);
      for (const script of scripts) {
        const match = script.textContent?.match(/ytInitialPlayerResponse\s*=\s*(\{.*?\})\s*;/s);
        if (match) return JSON.parse(match[1]);
      }
    } catch (error) { console.debug('Player response parse failed', error); }
    return null;
  }

  function parseTimedCaptions(body, contentType = '') {
    const text = String(body || '').trim();
    if (!text) return [];

    // YouTube's json3 response.
    if (text.startsWith('{') || contentType.includes('json')) {
      try {
        const data = JSON.parse(text);
        const events = Array.isArray(data.events) ? data.events : [];
        return events.filter(e => e && Number.isFinite(Number(e.tStartMs)) && Array.isArray(e.segs))
          .map(e => ({
            start: Number(e.tStartMs) / 1000,
            end: (Number(e.tStartMs) + Number(e.dDurationMs || 2500)) / 1000,
            text: e.segs.map(seg => seg.utf8 || '').join('').replace(/\s+/g, ' ').trim()
          })).filter(e => e.text);
      } catch { /* Try XML/VTT parsers below. */ }
    }

    // WebVTT response.
    if (/WEBVTT/i.test(text) || contentType.includes('vtt')) {
      const toSeconds = value => {
        const parts = value.trim().replace(',', '.').split(':').map(Number);
        if (parts.some(n => !Number.isFinite(n))) return NaN;
        return parts.length === 3 ? parts[0] * 3600 + parts[1] * 60 + parts[2]
          : parts.length === 2 ? parts[0] * 60 + parts[1] : NaN;
      };
      const cues = [];
      const blocks = text.replace(/^WEBVTT[^\n]*\n/i, '').split(/\n\s*\n/);
      for (const block of blocks) {
        const lines = block.split(/\r?\n/);
        const timingIndex = lines.findIndex(line => line.includes('-->'));
        if (timingIndex < 0) continue;
        const match = lines[timingIndex].match(/(\d{2}:)?\d{2}:\d{2}[.,]\d{3}\s*-->\s*(\d{2}:)?\d{2}:\d{2}[.,]\d{3}/);
        if (!match) continue;
        const [a, b] = match[0].split(/\s*-->\s*/);
        const cueText = lines.slice(timingIndex + 1).join(' ').replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
        const start = toSeconds(a), end = toSeconds(b);
        if (cueText && Number.isFinite(start) && Number.isFinite(end)) cues.push({ start, end, text: cueText });
      }
      if (cues.length) return cues;
    }

    // YouTube srv3/ttml XML responses.
    if (text.startsWith('<') || contentType.includes('xml')) {
      try {
        const doc = new DOMParser().parseFromString(text, 'text/xml');
        if (doc.querySelector('parsererror')) return [];
        const cues = [];
        for (const node of Array.from(doc.getElementsByTagName('text'))) {
          const start = Number(node.getAttribute('start'));
          const duration = Number(node.getAttribute('dur') || 2.5);
          const value = (node.textContent || '').replace(/\s+/g, ' ').trim();
          if (value && Number.isFinite(start)) cues.push({ start, end: start + (Number.isFinite(duration) ? duration : 2.5), text: value });
        }
        for (const node of Array.from(doc.getElementsByTagName('p'))) {
          const startMs = Number(node.getAttribute('t'));
          const durationMs = Number(node.getAttribute('d') || 2500);
          const value = (node.textContent || '').replace(/\s+/g, ' ').trim();
          if (value && Number.isFinite(startMs)) cues.push({ start: startMs / 1000, end: (startMs + durationMs) / 1000, text: value });
        }
        return cues.sort((a, b) => a.start - b.start);
      } catch { return []; }
    }
    return [];
  }

  async function findYouTubeTranscript() {
    if (!ensureUi()) return;
    await loadSettings();
    const button = Array.from(widget.querySelectorAll('button')).find(b => b.textContent === 'Find subtitles');
    if (button) button.disabled = true;
    setStatus('Looking for available YouTube subtitle tracks…');
    try {
      const response = getPlayerResponse();
      const tracks = response?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
      if (!tracks.length) {
        throw new Error('No YouTube caption tracks were exposed for this video. Turn on CC if available, or use a video with captions.');
      }

      const preferred = sourceLanguage !== 'auto'
        ? tracks.filter(t => t.languageCode?.toLowerCase().startsWith(sourceLanguage.toLowerCase())) : [];
      const orderedTracks = [...preferred, ...tracks.filter(t => !preferred.includes(t) && !t.kind?.includes('asr')),
        ...tracks.filter(t => !preferred.includes(t) && t.kind?.includes('asr'))];
      const formats = ['json3', 'srv3', 'vtt', 'ttml'];
      const failures = [];
      let result = null;

      for (const track of orderedTracks) {
        if (!track.baseUrl) { failures.push(`${track.languageCode || 'unknown'}: missing URL`); continue; }
        for (const format of formats) {
          try {
            const url = new URL(track.baseUrl, location.origin);
            url.searchParams.set('fmt', format);
            const fetched = await chrome.runtime.sendMessage({ type: 'YTST_FETCH_CAPTIONS', url: url.toString() });
            if (!fetched?.ok) {
              failures.push(`${track.languageCode || 'unknown'}/${format}: ${fetched?.error || 'caption request failed'}`);
              if ([403, 429].includes(fetched?.status)) break;
              continue;
            }
            const body = fetched.body || '';
            if (!body.trim()) { failures.push(`${track.languageCode || 'unknown'}/${format}: empty response (HTTP ${fetched.status || 'unknown'})`); continue; }
            const cues = parseTimedCaptions(body, fetched.contentType || '');
            if (cues.length) { result = { track, cues, format }; break; }
            failures.push(`${track.languageCode || 'unknown'}/${format}: unrecognized/empty captions`);
          } catch (error) {
            failures.push(`${track.languageCode || 'unknown'}/${format}: ${error.message || 'request failed'}`);
          }
        }
        if (result) break;
      }

      if (!result) {
        const summary = failures.slice(0, 4).join('; ');
        throw new Error(`YouTube provided caption tracks, but none could be read. ${summary || 'The requests returned no usable captions.'}`);
      }

      timedTrack = result.cues;
      timedTrackIndex = -1; timedTrackLast = ''; active = true;
      videoElement = player?.querySelector('video');
      if (startButton) startButton.textContent = 'Stop translation';
      setStatus(`Found ${timedTrack.length} captions · ${result.track.languageCode || 'unknown'} · ${result.format} · ${engineLabel(engine)}`);
      player?.classList.remove('ytsub-translating');
      if (timedTrackTimer) clearInterval(timedTrackTimer);
      timedTrackTimer = setInterval(updateTimedTrack, 180);
    } catch (error) {
      setStatus(error.message || 'Could not find subtitles.');
    } finally { if (button) button.disabled = false; }
  }

  function googleLyricsSearchUrl() {
    const meta = getVideoMetadata();
    const title = String(meta.title || meta.videoTitle || document.title.replace(/\s*-\s*YouTube$/, '')).trim();
    const artist = String(meta.artist || meta.channel || '').replace(/\s*-\s*Topic$/i, '').trim();
    // Search by both artist and exact track title to avoid unrelated songs
    // with the same or similar title.
    const searchTerms = artist
      ? `"${artist}" "${title}" lyrics`
      : `"${title}" lyrics`;
    return `https://www.google.com/search?q=${encodeURIComponent(searchTerms)}`;
  }

  function getVideoMetadata() {
    const response = getPlayerResponse();
    const details = response?.videoDetails || {};
    const title = (details.title || document.querySelector('h1.ytd-watch-metadata yt-formatted-string')?.textContent || document.title.replace(/\s*-\s*YouTube$/, '')).trim();
    const author = (details.author || document.querySelector('#owner #channel-name')?.textContent || '').trim();
    const description = String(details.shortDescription || '');
    const duration = Number(details.lengthSeconds || 0);
    let artist = '', rawArtist = '', track = title;

    // Handles common official-video formats such as:
    // "阿部真央 (Mao Abe) - immorality (Arranged by 岡崎体育) [Live ...]"
    const split = title.match(/^(.+?)\s+[–—-]\s+(.+)$/);
    if (split) {
      rawArtist = split[1].trim();
      artist = rawArtist.replace(/\s*\([^)]*\)\s*$/, '').trim();
      track = split[2].trim();
    }
    // Remove presentation/version annotations from the song title, not from
    // the video metadata. In particular, an arranger is not the lead artist.
    track = track
      .replace(/\s*\[(?:live|official|music video|mv|lyrics?|audio|visuali[sz]er|hd|4k)[^\]]*\]\s*$/i, '')
      .replace(/\s*\((?:arranged by|arrangement by|live from|official|lyrics?|audio|music video|mv)[^)]*\)\s*/ig, ' ')
      .replace(/\s+/g, ' ').trim();
    if (!artist && author) artist = author.replace(/\s*\-\s*Topic$/i, '').trim();
    const cleanAuthor = author.replace(/\s*-\s*Topic$/i, '').trim();
    const artistAliases = [...new Set([artist, rawArtist, ...((rawArtist.match(/\(([^)]+)\)/) || []).slice(1)), cleanAuthor].filter(Boolean))];
    return { title: track, artist: artist || cleanAuthor, artistAliases, description, duration, videoTitle: title, channel: author };
  }

  function parseLrc(text) {
    const source = String(text || '').replace(/\uFEFF/g, '');
    const lines = [];
    // LRC timestamps.
    for (const raw of source.split(/\r?\n/)) {
      const matches = [...raw.matchAll(/\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g)];
      const lyric = raw.replace(/\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]/g, '').trim();
      if (!lyric) continue;
      for (const m of matches) {
        const fraction = m[3] || '0';
        const start = Number(m[1]) * 60 + Number(m[2]) + Number(fraction.padEnd(3, '0')) / 1000;
        lines.push({ start, end: start + 5, text: lyric });
      }
    }
    // WebVTT and SubRip (SRT) cue timestamps.
    if (!lines.length) {
      const stamp = /(\d{1,2}):(\d{2}):(\d{2})[,.](\d{3})\s*-->\s*(\d{1,2}):(\d{2}):(\d{2})[,.](\d{3})/;
      const blocks = source.split(/\n\s*\n/);
      for (const block of blocks) {
        const rows = block.split(/\r?\n/);
        const idx = rows.findIndex(row => stamp.test(row));
        if (idx < 0) continue;
        const m = rows[idx].match(stamp);
        const toSeconds = (h,mi,se,ms) => Number(h)*3600 + Number(mi)*60 + Number(se) + Number(ms)/1000;
        const text = rows.slice(idx+1).join(' ').replace(/<[^>]+>/g,'').replace(/\{\\an\d+\}/g,'').trim();
        if (text) lines.push({start:toSeconds(...m.slice(1,5)),end:toSeconds(...m.slice(5,9)),text});
      }
    }
    return lines.sort((a,b) => a.start-b.start).map((line,i,all) => ({...line,end: all[i+1]?.start || line.end}));
  }

  function extractTimedLyricsFromDescription(description) {
    const source = String(description || '').replace(/\r/g, '\n');
    if (!source) return '';
    const timestampLine = /^\s*(?:\[(\d{1,2}:\d{2}(?:[.:]\d{1,3})?)\]|(\d{1,2}:\d{2}(?:[.:]\d{1,3})?))\s+(.{2,})\s*$/;
    const found = [];
    for (const line of source.split('\n')) {
      const match = line.match(timestampLine);
      if (!match) continue;
      const lyric = match[3].trim();
      // Reject ordinary chapter labels and URL/time metadata; require lyric-like text.
      if (lyric.length < 3 || /^https?:\/\//i.test(lyric) || /^(?:intro|outro|music|official video|歌詞|lyrics?)$/i.test(lyric)) continue;
      found.push(`[${match[1] || match[2]}] ${lyric}`);
    }
    return found.length >= 4 ? found.join('\n') : '';
  }

  function extractLyricLines(rawLyrics) {
    const ignored = /^(?:verse|chorus|bridge|pre[- ]?chorus|intro|outro|refrain|lyrics?|original lyrics?|translation|english|romaji|kanji|full version|tv size|作詞|作曲|歌詞)$/i;
    return String(rawLyrics || '').replace(/\r/g, '\n').split('\n')
      .map(line => line.replace(/^\s*(?:\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]\s*)+/, '').replace(/^\s*\d+[.)-]\s*/, '').replace(/<[^>]*>/g, '').trim())
      .filter(line => line.length >= 2 && !ignored.test(line) && !/^https?:\/\//i.test(line))
      .filter((line, i, all) => i === 0 || line !== all[i - 1]).slice(0, 240);
  }

  async function rankPlainLyricCandidates(candidates) {
    const ranked = [];
    for (const candidate of candidates) {
      const lines = extractLyricLines(candidate.lyrics || '');
      if (lines.length < 4) continue;
      const sample = lines.slice(0, 12).join(' ');
      let language = inferLyricLanguageFromText(sample) || '';
      if (!language) { try { language = await detectSource(sample); } catch (_) {} }
      const isEnglish = language === 'en' || (!language && sourceLanguage === 'en');
      const preferred = sourceLanguage !== 'auto' && language === sourceLanguage;
      ranked.push({...candidate, lines, language, score:(isEnglish ? 0 : 1000) + (preferred ? 300 : 0) + Math.min(lines.length, 240)});
    }
    return ranked.sort((a,b) => b.score-a.score);
  }

  async function rankTimedLyricCandidates(candidates) {
    const ranked = [];
    for (const candidate of candidates) {
      const parsed = parseLrc(candidate.lyrics || '');
      if (!parsed.length) continue;
      const sample = parsed.slice(0, 12).map(cue => cue.text).join(' ');
      let language = inferLyricLanguageFromText(sample) || '';
      if (!language) {
        try { language = await detectSource(sample); } catch (_) { language = ''; }
      }
      // The requested behavior is original-language timing first. English
      // tracks remain a fallback only when no non-English timed candidate exists.
      const isEnglish = language === 'en' || (!language && sourceLanguage === 'en');
      const preferredLanguage = sourceLanguage !== 'auto' && language === sourceLanguage;
      const count = parsed.length;
      ranked.push({ ...candidate, parsed, language, score: (isEnglish ? 0 : 1000) + (preferredLanguage ? 200 : 0) + Math.min(count, 500) });
    }
    return ranked.sort((a, b) => b.score - a.score);
  }

  function searchLyricsInLoadedYouTubeComments() {
    const videoId = getVideoId();
    if (!videoId) return [];
    const seen = new Set();
    const results = [];
    const nodes = document.querySelectorAll('ytd-comment-thread-renderer #content-text, ytd-comment-view-model #content-text, #comments ytd-comment-renderer #content-text');
    for (const node of nodes) {
      const raw = (node.innerText || node.textContent || '').replace(/\u00a0/g, ' ').trim();
      const lines = raw.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
      const normalized = raw.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
      if (normalized.length < 100 || seen.has(normalized)) continue;
      // Keep lyric-like comments only: multi-line verses, or substantial
      // blocks of text. Short reactions and ordinary discussion are ignored.
      const words = raw.match(/[\p{L}\p{N}']+/gu) || [];
      const lyricLike = lines.length >= 4 || (raw.length >= 320 && words.length >= 45);
      if (!lyricLike || words.length < 20) continue;
      if (/https?:\/\/|subscribe to my channel|check out my channel|giveaway|promo code/i.test(raw)) continue;
      seen.add(normalized);
      const thread = node.closest('ytd-comment-thread-renderer, ytd-comment-view-model, ytd-comment-renderer');
      const permalink = thread?.querySelector('#published-time-text a, a[href*="lc="]')?.href;
      results.push({
        source: 'YouTube Comments',
        url: permalink || `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}#comments`,
        lyrics: raw,
        discovery: 'Public comments already loaded on this YouTube video'
      });
      if (results.length >= 5) break;
    }
    return results;
  }

  async function findLyricsIndependently() {
    if (!ensureUi()) return;
    await loadSettings();
    const button = Array.from(widget.querySelectorAll('button')).find(b => b.textContent === 'Find lyrics independently');
    if (button) button.disabled = true;
    setStatus('Searching for lyrics with real timestamps…');
    try {
      const meta = getVideoMetadata();
      if (!meta.title) throw new Error('Could not read this video title.');
      const query = `${meta.artist} ${meta.title}`.trim();
      const descriptionLyrics = extractTimedLyricsFromDescription(meta.description);
      const result = await chrome.runtime.sendMessage({type:'YTST_SEARCH_LYRICS', query, title:meta.title, artist:meta.artist, artistAliases:meta.artistAliases, duration:meta.duration});
      const lrclibItems = result?.ok && Array.isArray(result.items) ? result.items : [];
      // Do not blindly take LRCLIB's first match: it is often an English
      // translation. Prefer a timed track in the song's original language.
      const descriptionCandidate = descriptionLyrics ? { item: { artistName: meta.artist, trackName: meta.title }, lyrics: descriptionLyrics, source: 'YouTube video description' } : null;
      const timedDescription = descriptionCandidate ? await rankTimedLyricCandidates([descriptionCandidate]) : [];
      const timedLrclib = await rankTimedLyricCandidates(lrclibItems.map(item => ({
        item, lyrics: item.syncedLyrics || '', source: 'LRCLIB'
      })).filter(candidate => candidate.lyrics));
      let chosen = timedDescription[0] || timedLrclib[0] || null;
      let item = chosen?.item || null;
      let cues = chosen?.parsed || [];
      let sourceLabel = chosen?.source || 'LRCLIB';
      let plainCandidate = null;

      if (!cues.length) {
        setStatus('No timestamped match in LRCLIB. Checking external lyric sources…');
        const external = await chrome.runtime.sendMessage({
          type: 'YTST_SEARCH_EXTERNAL_LYRICS',
          title: meta.title, artist: meta.artist
        });
        let externalItems = external?.ok && Array.isArray(external.items) ? external.items : [];
        // Add public lyric-like comments from the currently loaded YouTube
        // discussion as one more independent source. Existing sources remain.
        const youtubeCommentItems = searchLyricsInLoadedYouTubeComments();
        externalItems = [...externalItems, ...youtubeCommentItems];
        // Search the open web with Google as a discovery engine, not just the
        // fixed list of lyric domains. This can find independent subtitle files
        // and lyric pages on sites the extension has never seen before.
        setStatus('Checking Google Search for independent subtitles and lyrics across the web…');
        try {
          const google = await chrome.runtime.sendMessage({
            type: 'YTST_SEARCH_GOOGLE_LYRICS', title: meta.title, artist: meta.artist
          });
          if (google?.ok && Array.isArray(google.items)) externalItems = [...externalItems, ...google.items];
        } catch (googleError) { console.warn('[Novita Translate] Google Search fallback:', googleError); }
        setStatus('Google did not provide enough results. Searching Bing, DuckDuckGo and additional lyric sites…');
        try {
          const alternate = await chrome.runtime.sendMessage({
            type: 'YTST_SEARCH_ALTERNATIVE_LYRICS', title: meta.title, artist: meta.artist, videoId: getVideoId()
          });
          if (alternate?.ok && Array.isArray(alternate.items)) externalItems = [...externalItems, ...alternate.items];
        } catch (searchError) { console.warn('[Novita Translate] Alternative search:', searchError); }
        // Gemini is an additional optional discovery source; it requires a key
        // configured in the extension popup and never replaces existing sources.
        try {
          const gemini = await chrome.runtime.sendMessage({
            type: 'YTST_SEARCH_GEMINI_LYRICS', title: meta.title, artist: meta.artist
          });
          if (gemini?.ok && Array.isArray(gemini.items)) externalItems = [...externalItems, ...gemini.items];
          else if (gemini?.error) console.warn('[Novita Translate] Gemini lyric search:', gemini.error);
        } catch (geminiError) { console.warn('[Novita Translate] Gemini lyric search:', geminiError); }
        // Some lyric pages expose LRC-style timestamps in their text. Preserve
        // those real timestamps instead of discarding the result as plain lyrics.
        const timedExternal = await rankTimedLyricCandidates(externalItems.map(candidate => ({
          item: candidate, lyrics: candidate.lyrics || '', source: candidate.source || 'external lyric source'
        })).filter(candidate => candidate.lyrics));
        if (timedExternal.length) {
          chosen = timedExternal[0];
          item = chosen.item;
          cues = chosen.parsed;
          sourceLabel = chosen.source;
        } else {
          const plainCandidates = externalItems.filter(x => x?.lyrics).map(candidate => ({
            item: candidate, lyrics: candidate.lyrics, source: candidate.source || 'external lyric source'
          }));
          // Include plain lyrics for source matching, but never invent timestamps for them.
          for (const lyricItem of lrclibItems) {
            if (lyricItem?.plainLyrics) plainCandidates.push({ item: lyricItem, lyrics: lyricItem.plainLyrics, source: 'LRCLIB' });
          }
          if (item?.plainLyrics) plainCandidates.push({ item, lyrics: item.plainLyrics, source: 'LRCLIB' });
          const rankedPlain = await rankPlainLyricCandidates(plainCandidates);
          plainCandidate = rankedPlain[0] || null;
          if (!plainCandidate) {
            const source = externalItems.find(x => x?.lyrics)?.source || 'external sources';
            throw new Error(`Lyrics were found at ${source}, but no usable original-language text was available.`);
          }
          sourceLabel = `${plainCandidate.source} · untimed lyrics`;
        }
      }

      if (!cues.length && plainCandidate) {
        lyricTrack = []; timedTrack = []; lyricMode = false; active = false;
        lyricSourceLanguage = plainCandidate.language || sourceLanguage || 'auto';
        setStatus(`Lyrics were found at ${plainCandidate.source}, but they have no real timestamps. Use Search Lyrics on Google to find another timed source.`);
        return;
      }

      lyricTrack = cues;
      timedTrack = lyricTrack;
      lyricMode = true;
      timedTrackIndex = -1; timedTrackLast = ''; active = true;
      videoElement = player?.querySelector('video');
      if (startButton) startButton.textContent = 'Stop translation';
      lyricSourceLanguage = 'auto';
      const lyricSample = cues.slice(0, 12).map(c => c.text).join(' ');
      try { lyricSourceLanguage = await detectSource(lyricSample); }
      catch (languageError) {
        lyricSourceLanguage = inferLyricLanguageFromText(lyricSample) || (sourceLanguage !== 'auto' ? sourceLanguage : 'auto');
      }
      if (lyricSourceLanguage === 'auto' && (engine === 'mymemory')) {
        throw new Error('Timed lyrics were found, but their language could not be detected. Choose the original lyric language in the extension settings and try again.');
      }
      setStatus(`Original-language timed lyrics selected${lyricSourceLanguage ? ` · ${lyricSourceLanguage}` : ''} · ${item?.artistName || meta.artist} — ${item?.trackName || meta.title} (${sourceLabel}); translating to English`);
      if (timedTrackTimer) clearInterval(timedTrackTimer);
      timedTrackTimer = setInterval(updateTimedTrack, 180);
    } catch (error) {
      setStatus(error.message || 'Independent lyric search failed.');
    } finally { if (button) button.disabled = false; }
  }

  function updateTimedTrack() {
    if (!active || !videoElement || !timedTrack.length) return;
    const t = videoElement.currentTime;
    let lo = 0, hi = timedTrack.length - 1, found = -1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (timedTrack[mid].start <= t) { found = mid; lo = mid + 1; } else hi = mid - 1; }
    if (found < 0 || t > timedTrack[found].end) { showCaption(''); return; }
    if (found === timedTrackIndex) return;
    timedTrackIndex = found;
    const currentSegment = timedTrack[found];
    const line = currentSegment.text;
    if (line === timedTrackLast) return;
    timedTrackLast = line;
    if (currentSegment.translatedText) {
      showCaption(currentSegment.translatedText, line);
      return;
    }
    if (lyricSourceLanguage === 'en') { showCaption(line); return; }
    translateTimedLine(line);
  }

  async function translateTimedLine(line) {
    try {
      if (lyricSourceLanguage === 'auto') lyricSourceLanguage = await detectSource(line);
      if (lyricSourceLanguage === 'en') { showCaption(line); return; }
      const result = await chrome.runtime.sendMessage({ type: 'YTST_TRANSLATE', payload: { text: line, engine, sourceLanguage: lyricSourceLanguage, targetLanguage: 'en' } });
      if (!result?.ok) throw new Error(result?.error || 'Translation failed');
      if (timedTrack[timedTrackIndex]?.text === line) showCaption(result.translation);
    } catch (error) { setStatus(error.message || 'Translation failed'); }
  }

  function getCaptionText() {
    const root = document.querySelector('.ytp-caption-window-container');
    if (!root) return '';
    const segments = root.querySelectorAll('.ytp-caption-segment');
    const text = Array.from(segments, node => node.textContent?.trim()).filter(Boolean).join(' ');
    return text.replace(/\s+/g, ' ').trim();
  }


  function inferLyricLanguageFromText(text) {
    const value = String(text || '');
    if (/[\u3040-\u30ff]/.test(value)) return 'ja';
    if (/[\uac00-\ud7af]/.test(value)) return 'ko';
    if (/[\u4e00-\u9fff]/.test(value)) return 'zh';
    if (/[\u0600-\u06ff]/.test(value)) return 'ar';
    if (/[\u0400-\u04ff]/.test(value)) return 'ru';
    return '';
  }

  async function detectSource(text) {
    if (!('LanguageDetector' in self)) {
      throw new Error('Automatic language detection is unavailable in this browser. Choose the subtitle language in extension settings.');
    }
    if (!detector) {
      const availability = await LanguageDetector.availability();
      if (availability === 'unavailable') throw new Error('Chrome language detection is unavailable. Choose the subtitle language in extension settings.');
      detector = await LanguageDetector.create();
    }
    const results = await detector.detect(text);
    const best = results?.[0];
    if (!best?.detectedLanguage || (best.confidence ?? 0) < 0.55) {
      throw new Error('Could not detect the subtitle language. Choose it manually in extension settings.');
    }
    return String(best.detectedLanguage).toLowerCase().split('-')[0];
  }

  async function loadSettings() {
    const settings = await chrome.storage.sync.get({
      enabled: true,
      engine: 'mymemory',
      sourceLanguage: 'auto'
    });
    enabled = settings.enabled !== false;
    engine = ['mymemory', 'google', 'mozhi'].includes(settings.engine) ? settings.engine : 'mymemory';
    if (settings.engine !== engine) await chrome.storage.sync.set({ engine });
    sourceLanguage = settings.sourceLanguage || 'auto';
  }

  async function onToggleTranslation() {
    if (active) { stopTranslation(); return; }
    await loadSettings();
    if (!enabled) { setStatus('Enable the extension from its Chrome popup first.'); return; }
    const caption = getCaptionText();
    startButton.disabled = true;
    try {
      let detectedSource = sourceLanguage;
      // Start listening even when CC has not appeared yet. The caption observer
      // will pick up the first subtitle as soon as YouTube renders it.
      if (caption && (engine === 'mymemory') && detectedSource === 'auto') {
        setStatus(`Detecting subtitle language for ${engineLabel(engine)}…`);
        detectedSource = await detectSource(caption);
      }
      active = true;
      sourceLanguage = detectedSource;
      player?.classList.remove('ytsub-translating');
      startButton.textContent = 'Stop translation';
      setStatus(caption ? `Using ${engineLabel(engine)} · English` : 'Waiting for captions. Turn on YouTube CC.');
      lastCaption = '';
      if (caption) queueCaption();
    } catch (error) {
      console.error('[Novita Translate]', error);
      setStatus(error?.message || 'Could not start translation.');
      if (startButton) startButton.textContent = 'Start translation';
    } finally {
      if (startButton) startButton.disabled = false;
    }
  }

  function engineLabel(value) {
    return ({ mymemory: 'MyMemory', google: 'Google Translate', mozhi: 'Mozhi' })[value] || value;
  }

  function stopTranslation() {
    active = false;
    busy = false;
    if (timedTrackTimer) clearInterval(timedTrackTimer);
    timedTrackTimer = null; timedTrack = []; timedTrackIndex = -1;
    pendingCaption = '';
    lastCaption = '';
    captionNode?.classList.remove('is-visible');
    player?.classList.remove('ytsub-translating');
    if (startButton) startButton.textContent = 'Start translation';
    setStatus('Translation stopped');
  }

  function showCaption(text, originalText = '') {
    if (!captionTextNode || !captionNode) return;
    captionTextNode.textContent = text;
    if (captionOriginalNode) {
      captionOriginalNode.textContent = originalText;
      captionOriginalNode.hidden = !originalText;
    }
    captionNode.classList.toggle('is-visible', Boolean(text));
    // Replace native captions only after an actual translated caption is ready.
    // If the source is already English, leave YouTube's original CC visible.
    player?.classList.toggle('ytsub-translating', Boolean(text) && sourceLanguage !== TARGET_LANGUAGE);
  }

  function remember(key, translated) {
    cache.set(key, translated);
    if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value);
  }

  async function translateCaption(text) {
    if (!active || !text) return;
    // If the user started before the first CC line appeared, detect the source
    // language when MyMemory is selected and Auto is enabled.
    if ((engine === 'mymemory') && sourceLanguage === 'auto') {
      try {
        setStatus(`Detecting subtitle language for ${engineLabel(engine)}…`);
        sourceLanguage = await detectSource(text);
      } catch (error) {
        setStatus(error?.message || 'Could not detect the subtitle language.');
        return;
      }
      if (!active) return;
    }
    if (sourceLanguage === TARGET_LANGUAGE) {
      showCaption('');
      player?.classList.remove('ytsub-translating');
      setStatus('Subtitles are already in English. YouTube CC remains visible.');
      return;
    }
    const cacheKey = `${engine}|${sourceLanguage}|${text}`;
    if (cache.has(cacheKey)) {
      showCaption(cache.get(cacheKey));
      return;
    }
    busy = true;
    try {
      setStatus(`Translating with ${engineLabel(engine)}…`);
      const result = await chrome.runtime.sendMessage({
        type: 'YTST_TRANSLATE',
        payload: { text, engine, sourceLanguage, targetLanguage: TARGET_LANGUAGE }
      });
      if (!active) return;
      if (!result?.ok) throw new Error(result?.error || 'Translation failed.');
      remember(cacheKey, result.translation);
      if (getCaptionText() === text) {
        showCaption(result.translation);
        setStatus(`${engineLabel(engine)} · English`);
      }
    } catch (error) {
      console.warn('[Novita Translate] Caption translation failed:', error);
      setStatus(`${engineLabel(engine)}: ${error?.message || 'translation failed'}`);
    } finally {
      busy = false;
      const current = getCaptionText();
      if (active && current && current !== text) {
        lastCaption = current;
        pendingCaption = current;
        processPendingCaption();
      } else if (pendingCaption && active) {
        processPendingCaption();
      }
    }
  }

  function processPendingCaption() {
    if (!active || busy || !pendingCaption) return;
    const next = pendingCaption;
    pendingCaption = '';
    translateCaption(next);
  }

  function queueCaption() {
    if (!active) return;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      const text = getCaptionText();
      if (!text) {
        showCaption('');
        lastCaption = '';
        pendingCaption = '';
        return;
      }
      if (text === lastCaption) return;
      lastCaption = text;
      pendingCaption = text;
      processPendingCaption();
    }, 160);
  }

  function observeCaptions() {
    const root = document.querySelector('.ytp-caption-window-container');
    if (!root || root === observedCaptionRoot) return;
    if (observer) observer.disconnect();
    observedCaptionRoot = root;
    observer = new MutationObserver(() => { if (active) queueCaption(); });
    observer.observe(root, { childList: true, subtree: true, characterData: true });
  }

  async function applyEnabledState() {
    await loadSettings();
    if (!ensureUi()) return;
    widget.style.display = enabled ? 'flex' : 'none';
    if (!enabled && active) stopTranslation();
  }

  function onNavigation() {
    const id = getVideoId();
    if (id === lastVideoId) return;
    lastVideoId = id;
    stopTranslation();
    cache.clear();
    detector = null;
    if (observer) observer.disconnect();
    observer = null;
    observedCaptionRoot = null;
    setTimeout(() => { ensureUi(); observeCaptions(); applyEnabledState(); }, 700);
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'sync' && area !== 'local') return;
    if (changes.enabled) {
      enabled = changes.enabled.newValue !== false;
      if (widget) widget.style.display = enabled ? 'flex' : 'none';
      if (!enabled && active) stopTranslation();
    }
    if (changes.engine || changes.sourceLanguage) {
      loadSettings().then(() => {
        if (active) stopTranslation();
        setStatus('Settings changed. Start translation again.');
      });
    }
  });

  // Only inspect YouTube's caption container; never observe the whole page.
  const boot = async () => {
    await applyEnabledState();
    observeCaptions();
    document.addEventListener('yt-navigate-finish', onNavigation, true);
    navigationTimer = setInterval(() => {
      onNavigation();
      if (!player?.isConnected || !widget?.isConnected) ensureUi();
      if (!observedCaptionRoot?.isConnected) {
        observedCaptionRoot = null;
        observeCaptions();
      }
    }, 3000);
  };
  boot();
})();

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'YTST_GET_VIDEO_TIME') { sendResponse({ ok: true, currentTime: document.querySelector('.html5-video-player video')?.currentTime || 0 }); return false; }
});
