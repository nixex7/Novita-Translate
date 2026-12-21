const MODEL = '@cf/openai/whisper-large-v3-turbo';
// Keep the raw audio below the model request budget after Base64 expansion (~4/3).
// This raises the old, arbitrary 10 MiB app limit while leaving memory headroom in Workers.
const MAX_AUDIO_BYTES = 18 * 1024 * 1024;
const AUDIO_TYPES = new Set([
  'audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/m4a', 'audio/wav',
  'audio/x-wav', 'audio/webm', 'audio/ogg', 'audio/flac'
]);
const recentRequests = new Map();
const okOrigin = origin =>
  /^chrome-extension:\/\/[a-p]{32}$/.test(origin) ||
  /^moz-extension:\/\/[0-9a-f-]{36}$/.test(origin);
const json = (data, status, origin) => new Response(JSON.stringify(data), {
  status,
  headers: {
    'content-type': 'application/json',
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'POST,OPTIONS',
    'access-control-allow-headers': 'content-type',
    'vary': 'Origin'
  }
});
const validVideoId = id => /^[A-Za-z0-9_-]{11}$/.test(id);
const youtubeUrl = id => 'https://www.youtube.com/watch?v=' + encodeURIComponent(id);

function checkBestEffortLimit(request, videoId) {
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const now = Date.now();
  for (const [key, timestamps] of recentRequests) {
    const fresh = timestamps.filter(time => now - time < 60 * 60 * 1000);
    if (fresh.length) recentRequests.set(key, fresh);
    else recentRequests.delete(key);
  }
  const history = recentRequests.get(ip) || [];
  if (history.filter(time => now - time < 60 * 60 * 1000).length >= 5) return false;
  const videoKey = ip + ':' + videoId;
  const videoHistory = recentRequests.get(videoKey) || [];
  if (videoHistory.some(time => now - time < 10 * 60 * 1000)) return false;
  recentRequests.set(ip, [...history, now]);
  recentRequests.set(videoKey, [...videoHistory, now]);
  return true;
}

async function readAudio(response, provider) {
  if (!response.ok) throw new Error(provider + ' HTTP ' + response.status);
  const mime = (response.headers.get('content-type') || '').split(';')[0].toLowerCase();
  if (!AUDIO_TYPES.has(mime)) throw new Error(provider + ' did not return an audio file.');
  if (!response.body) throw new Error(provider + ' returned an empty response.');
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > MAX_AUDIO_BYTES) {
        await reader.cancel();
        throw new Error('Audio exceeds Novita Whisper’s 18 MiB per-request limit. Use a shorter/lower-bitrate source or another extractor.');
      }
      chunks.push(part.value);
    }
  } finally {
    reader.releaseLock();
  }
  const audio = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    audio.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return audio;
}

async function samplecut(videoId, env) {
  const headers = {
    'content-type': 'application/json',
    accept: 'audio/mpeg,audio/wav,application/json',
    'x-client-name': 'Novita-Translate'
  };
  if (env.SAMPLECUT_API_KEY) headers.authorization = 'Bearer ' + env.SAMPLECUT_API_KEY;

  let lastError = 'Samplecut unavailable.';
  let consecutiveDeadlines = 0;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const response = await fetch('https://api.samplecut.app/v1/downloads', {
      method: 'POST',
      headers,
      body: JSON.stringify({ url: youtubeUrl(videoId), format: 'mp3', response: 'file' }),
      signal: AbortSignal.timeout(210000)
    });

    if (response.ok) return readAudio(response, 'Samplecut');

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    let payload = {};
    if (contentType.includes('application/json')) {
      payload = await response.json().catch(() => ({}));
    } else {
      await response.text().catch(() => '');
    }
    const apiError = payload?.error || {};
    const code = typeof apiError === 'object' ? apiError.code : '';
    const message = typeof apiError === 'object'
      ? (apiError.message || 'Samplecut HTTP ' + response.status)
      : (String(apiError || payload?.message || 'Samplecut HTTP ' + response.status));
    const retryable = apiError?.retryable === true;
    lastError = 'Samplecut ' + (code || ('HTTP ' + response.status)) + ': ' + message
      + ' (retryable: ' + retryable + ')';

    if (!retryable || attempt === 3) break;
    if (code === 'deadline_exceeded') {
      consecutiveDeadlines++;
      if (consecutiveDeadlines >= 2) break;
    }
    const retryAfter = Number(response.headers.get('retry-after') || 0);
    if (!Number.isFinite(retryAfter) || retryAfter < 0 || retryAfter > 6) {
      lastError += '; Retry-After=' + (Number.isFinite(retryAfter) ? retryAfter : 'unknown')
        + 's, skipped retry to avoid a long wait.';
      break;
    }
    if (retryAfter > 0) await new Promise(resolve => setTimeout(resolve, retryAfter * 1000));
  }
  throw new Error(lastError);
}


function safeMediaUrl(raw, provider) {
  let url;
  try { url = new URL(raw); } catch { throw new Error(provider + ' returned an invalid download URL.'); }
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new Error(provider + ' returned a non-HTTPS or credentialed download URL.');
  }
  const host = url.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host === '127.0.0.1'
      || host === '::1' || host.startsWith('10.') || host.startsWith('192.168.')
      || (host.startsWith('172.') && Number(host.split('.')[1]) >= 16 && Number(host.split('.')[1]) <= 31)) {
    throw new Error(provider + ' returned a private-network download URL.');
  }
  return url;
}

async function fetchProviderMedia(rawUrl, provider) {
  const url = safeMediaUrl(rawUrl, provider);
  const response = await fetch(url, { signal: AbortSignal.timeout(90000) });
  const mime = (response.headers.get('content-type') || '').split(';')[0].toLowerCase();
  if (AUDIO_TYPES.has(mime)) return readAudio(response, provider);
  if (!response.ok) throw new Error(provider + ' media download HTTP ' + response.status);
  throw new Error(provider + ' download URL did not return an audio content type (' + (mime || 'unknown') + ').');
}

function findDownloadUrl(value, depth = 0) {
  if (!value || depth > 5) return '';
  if (typeof value === 'string') {
    if (value.startsWith('https://')) return value;
    return '';
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findDownloadUrl(item, depth + 1);
      if (found) return found;
    }
    return '';
  }
  if (typeof value !== 'object') return '';
  const keys = ['downloadUrl', 'download_url', 'audioUrl', 'audio_url', 'url', 'link', 'streamUrl', 'stream_url'];
  for (const key of keys) {
    const candidate = value[key];
    if (typeof candidate === 'string' && candidate.startsWith('https://')) return candidate;
  }
  for (const candidate of Object.values(value)) {
    const found = findDownloadUrl(candidate, depth + 1);
    if (found) return found;
  }
  return '';
}

async function youtubeInfoDownload(videoId, env) {
  if (!env.RAPIDAPI_KEY) throw new Error('RapidAPI key is not configured (RAPIDAPI_KEY).');
  const host = 'youtube-info-download-api.p.rapidapi.com';
  const startUrl = new URL('https://' + host + '/ajax/download.php');
  startUrl.searchParams.set('url', youtubeUrl(videoId));
  startUrl.searchParams.set('format', 'mp3');
  // Reject videos beyond the standard duration instead of silently incurring
  // extended-duration multipliers on the provider's usage-based plan.
  startUrl.searchParams.set('max_duration', '180');

  const startResponse = await fetch(startUrl, {
    headers: {
      'x-rapidapi-key': env.RAPIDAPI_KEY,
      'x-rapidapi-host': host,
      accept: 'application/json'
    },
    signal: AbortSignal.timeout(45000)
  });
  const job = await startResponse.json().catch(() => ({}));
  if (!startResponse.ok || job?.success !== true) {
    throw new Error('YouTube Info & Download start HTTP ' + startResponse.status + ': '
      + (job?.message || job?.error || 'Download job could not be started.'));
  }

  // Only poll the documented progress endpoint; never fetch an arbitrary URL
  // supplied by a third-party response.
  let progressUrl;
  try { progressUrl = new URL(job.progress_url); }
  catch { throw new Error('YouTube Info & Download returned an invalid progress URL.'); }
  if (progressUrl.protocol !== 'https:' || progressUrl.hostname !== 'p.savenow.to'
      || progressUrl.pathname !== '/api/progress') {
    throw new Error('YouTube Info & Download returned an unexpected progress URL.');
  }

  const deadline = Date.now() + 10 * 60 * 1000;
  let temporaryFailures = 0;
  while (Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 1500));
    const progressResponse = await fetch(progressUrl, {
      signal: AbortSignal.timeout(20000)
    });
    if (progressResponse.status === 503) {
      temporaryFailures++;
      if (temporaryFailures > 20) throw new Error('YouTube Info & Download progress service remained unavailable.');
      continue;
    }
    const progress = await progressResponse.json().catch(() => ({}));
    if (progressResponse.status === 404) {
      throw new Error(progress?.message || 'YouTube Info & Download progress job was not found.');
    }
    if (!progressResponse.ok) {
      throw new Error('YouTube Info & Download progress HTTP ' + progressResponse.status + ': '
        + (progress?.message || progress?.text || 'Progress check failed.'));
    }
    if (Number(progress?.progress) >= 1000) {
      if (progress?.success && typeof progress.download_url === 'string' && progress.download_url) {
        return fetchProviderMedia(progress.download_url, 'YouTube Info & Download');
      }
      throw new Error(progress?.message || progress?.text || 'YouTube Info & Download conversion failed.');
    }
  }
  throw new Error('YouTube Info & Download timed out while preparing the MP3.');
}

async function apimemoMp3(videoId, env) {
  if (!env.RAPIDAPI_KEY) throw new Error('RapidAPI key is not configured (RAPIDAPI_KEY).');
  const url = new URL('https://youtube-mp310.p.rapidapi.com/download/mp3');
  url.searchParams.set('url', youtubeUrl(videoId));
  const response = await fetch(url, {
    headers: {
      'x-rapidapi-key': env.RAPIDAPI_KEY,
      'x-rapidapi-host': 'youtube-mp310.p.rapidapi.com',
      accept: 'application/json'
    },
    signal: AbortSignal.timeout(45000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error('APIMemo YouTube MP3 HTTP ' + response.status + ': '
    + (data?.message || data?.error || 'Request failed'));
  const mediaUrl = findDownloadUrl(data);
  if (!mediaUrl) throw new Error('APIMemo response did not contain downloadUrl.');
  return fetchProviderMedia(mediaUrl, 'APIMemo YouTube MP3');
}


function findAudioDownloadUrl(value, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 6) return '';
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findAudioDownloadUrl(item, depth + 1);
      if (found) return found;
    }
    return '';
  }
  const mediaType = String(value.mimeType || value.mime_type || value.mime
    || value.contentType || value.content_type || value.type || '').toLowerCase();
  const isAudio = mediaType.includes('audio') || value.audioOnly === true || value.audio_only === true;
  if (isAudio) {
    for (const key of ['downloadUrl', 'download_url', 'audioUrl', 'audio_url', 'url', 'link', 'streamUrl', 'stream_url']) {
      if (typeof value[key] === 'string' && value[key].startsWith('https://')) return value[key];
    }
  }
  for (const candidate of Object.values(value)) {
    const found = findAudioDownloadUrl(candidate, depth + 1);
    if (found) return found;
  }
  return '';
}

async function youtubeSearchDownload(videoId, env) {
  if (!env.RAPIDAPI_KEY) throw new Error('RapidAPI key is not configured (RAPIDAPI_KEY).');
  const host = 'youtube-search-and-download.p.rapidapi.com';
  const url = new URL('https://' + host + '/video/download');
  url.searchParams.set('id', videoId);
  url.searchParams.set('format', 'mp3');
  const response = await fetch(url, {
    headers: {
      'x-rapidapi-key': env.RAPIDAPI_KEY,
      'x-rapidapi-host': host,
      accept: 'application/json, audio/*'
    },
    signal: AbortSignal.timeout(90000)
  });
  const mime = (response.headers.get('content-type') || '').split(';')[0].toLowerCase();
  if (AUDIO_TYPES.has(mime)) return readAudio(response, 'YouTube Search and Download');
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error('YouTube Search and Download HTTP ' + response.status + ': '
    + (data?.message || data?.error || 'Request failed'));
  const mediaUrl = findAudioDownloadUrl(data) || findDownloadUrl(data);
  if (!mediaUrl) throw new Error('YouTube Search and Download response did not contain an audio/download URL.');
  return fetchProviderMedia(mediaUrl, 'YouTube Search and Download');
}

async function transcribeWithGroq(audio, env) {
  if (!env.GROQ_API_KEY) throw new Error('Groq fallback is not configured (optional GROQ_API_KEY secret).');
  const form = new FormData();
  form.append('file', new Blob([audio], { type: 'audio/mpeg' }), 'novita-audio.mp3');
  form.append('model', 'whisper-large-v3');
  form.append('response_format', 'verbose_json');
  form.append('timestamp_granularities[]', 'segment');
  const response = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + env.GROQ_API_KEY },
    body: form,
    signal: AbortSignal.timeout(180000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = data?.error?.message || data?.message || 'Groq HTTP ' + response.status;
    throw new Error(detail);
  }
  const transcript = typeof data.text === 'string' ? data.text.trim() : '';
  if (!transcript) throw new Error('Groq Whisper returned no transcript.');
  const segments = Array.isArray(data.segments) ? data.segments.map(segment => ({
    start: Number(segment.start) || 0,
    end: Number(segment.end) || 0,
    text: String(segment.text || '')
  })) : [];
  return { transcript, segments };
}

function normalizeSegments(value) {
  if (!Array.isArray(value)) return [];
  return value.map(segment => ({
    start: Number(segment?.start),
    end: Number(segment?.end),
    text: String(segment?.text || '').trim()
  })).filter(segment => Number.isFinite(segment.start)
    && Number.isFinite(segment.end) && segment.start >= 0
    && segment.end > segment.start && segment.text)
    .sort((a, b) => a.start - b.start);
}

// Whisper occasionally misses an opening vocal phrase. If the first pass
// starts unusually late, run one additional pass over the same audio and
// recover only an earlier, non-duplicated prefix. Never shift timestamps:
// the later, already-working segments remain untouched.
async function recoverOpeningSegments(audio, env, originalSegments) {
  const firstStart = originalSegments[0]?.start;
  if (!Number.isFinite(firstStart) || firstStart <= 8) {
    return { segments: originalSegments, openingRecovery: 'not-needed' };
  }

  try {
    const retry = await env.AI.run(MODEL, {
      audio: toBase64(audio),
      task: 'transcribe'
    });
    const retrySegments = normalizeSegments(retry?.segments);
    if (!retrySegments.length) {
      return { segments: originalSegments, openingRecovery: 'no-retry-segments' };
    }

    // Only accept retry cues that clearly precede the first-pass opening.
    // Require a meaningful lead so tiny timestamp variations cannot replace
    // the original transcript or create duplicate captions.
    const prefix = retrySegments.filter(segment =>
      segment.start < firstStart - 1.25 && segment.end <= firstStart + 0.75
    );
    if (!prefix.length || prefix[0].start >= firstStart - 1.25) {
      return { segments: originalSegments, openingRecovery: 'not-recovered' };
    }

    const merged = [...prefix];
    for (const segment of originalSegments) {
      const overlapsPrefix = prefix.some(candidate =>
        candidate.text.toLowerCase() === segment.text.toLowerCase()
        || (candidate.start < segment.end && candidate.end > segment.start)
      );
      if (!overlapsPrefix) merged.push(segment);
    }
    return {
      segments: merged.sort((a, b) => a.start - b.start),
      openingRecovery: 'recovered'
    };
  } catch {
    // Recovery is best-effort; a failed second pass must not discard a valid
    // first transcription.
    return { segments: originalSegments, openingRecovery: 'retry-failed' };
  }
}

function toBase64(bytes) {
  // Encode in bounded chunks to avoid a second full-size binary string in memory.
  // 0x6000 is divisible by 3, so chunk boundaries do not add intermediate padding.
  const parts = [];
  const chunkSize = 0x6000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    let binary = '';
    for (let j = 0; j < chunk.length; j += 0x4000) {
      binary += String.fromCharCode(...chunk.subarray(j, Math.min(j + 0x4000, chunk.length)));
    }
    parts.push(btoa(binary));
  }
  return parts.join('');
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const allowedOrigin = okOrigin(origin) ? origin : 'null';
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'access-control-allow-origin': allowedOrigin,
          'access-control-allow-methods': 'POST,OPTIONS',
          'access-control-allow-headers': 'content-type',
          'access-control-max-age': '86400',
          vary: 'Origin'
        }
      });
    }
    if (!okOrigin(origin)) return json({ error: 'Extension origin not allowed.' }, 403, allowedOrigin);
    if (request.method !== 'POST' || new URL(request.url).pathname !== '/v1/transcribe/youtube') {
      return json({ error: 'Not found.' }, 404, allowedOrigin);
    }
    if (!env.AI) return json({ error: 'Cloudflare Workers AI binding is not configured.' }, 503, allowedOrigin);

    let body;
    try {
      const raw = await request.text();
      if (raw.length > 4096) throw new Error('Request too large.');
      body = JSON.parse(raw);
    } catch {
      return json({ error: 'Invalid request body.' }, 400, allowedOrigin);
    }
    const videoId = String(body.videoId || '').trim();
    if (!validVideoId(videoId)) return json({ error: 'Invalid YouTube video ID.' }, 400, allowedOrigin);
    if (!checkBestEffortLimit(request, videoId)) {
      return json({ error: 'Usage limit reached. Please try again later.' }, 429, allowedOrigin);
    }

    let audio;
    let audioSource = '';
    const providersTried = [];
    for (const [name, provider] of [
      ['YouTube Search and Download (RapidAPI)', () => youtubeSearchDownload(videoId, env)],
      ['APIMemo YouTube MP3 (RapidAPI)', () => apimemoMp3(videoId, env)],
      ['YouTube Info & Download (RapidAPI)', () => youtubeInfoDownload(videoId, env)],
      ['Samplecut', () => samplecut(videoId, env)]
    ]) {
      try {
        audio = await provider();
        audioSource = name;
        break;
      } catch (error) {
        providersTried.push(name + ': ' + (error?.message || 'Unavailable'));
      }
    }
    if (!audio) {
      return json({
        error: 'Audio extraction failed. All four configured extractors were attempted in priority order.',
        providersTried
      }, 422, allowedOrigin);
    }

    let primaryError = null;
    try {
      const result = await env.AI.run(MODEL, { audio: toBase64(audio), task: 'transcribe' });
      if (typeof result?.text !== 'string' || !result.text.trim()) {
        throw new Error('Cloudflare Whisper returned no transcript.');
      }
      const firstPassSegments = normalizeSegments(result.segments);
      const opening = await recoverOpeningSegments(audio, env, firstPassSegments);
      return json({
        ok: true,
        videoId,
        transcript: result.text,
        segments: opening.segments,
        openingRecovery: opening.openingRecovery,
        audioSource,
        model: MODEL,
        transcriptionProvider: 'Cloudflare Workers AI',
        providersTried
      }, 200, allowedOrigin);
    } catch (error) {
      primaryError = error?.message || 'Unknown Cloudflare Whisper error';
    }

    // Groq is a secondary transcription provider only. Audio extraction order
    // remains unchanged; no API key is needed unless this fallback is enabled.
    try {
      const fallback = await transcribeWithGroq(audio, env);
      return json({
        ok: true,
        videoId,
        transcript: fallback.transcript,
        segments: fallback.segments,
        audioSource,
        model: 'whisper-large-v3',
        transcriptionProvider: 'Groq',
        fallbackFrom: 'Cloudflare Workers AI',
        primaryError,
        providersTried
      }, 200, allowedOrigin);
    } catch (error) {
      return json({
        error: 'Cloudflare Whisper failed: ' + primaryError + '. Groq secondary failed: ' + (error?.message || 'Unknown error'),
        audioSource,
        providersTried
      }, 502, allowedOrigin);
    }
  }
};
