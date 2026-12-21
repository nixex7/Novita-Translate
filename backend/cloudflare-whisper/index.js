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
    // Never hold the user request for a long provider backoff; move to the next fallback.
    if (!Number.isFinite(retryAfter) || retryAfter < 0 || retryAfter > 6) {
      lastError += '; Retry-After=' + (Number.isFinite(retryAfter) ? retryAfter : 'unknown')
        + 's, skipped retry to avoid a long wait.';
      break;
    }
    if (retryAfter > 0) await new Promise(resolve => setTimeout(resolve, retryAfter * 1000));
  }
  throw new Error(lastError);
}

function hostAllowed(host, configured) {
  const entries = String(configured || 'storage.googleapis.com,storage.cloud.google.com')
    .split(',').map(value => value.trim().toLowerCase()).filter(Boolean);
  return entries.some(entry => host === entry || (entry.startsWith('*.') && host.endsWith(entry.slice(1))));
}

async function fetchFirecrawlAudio(rawUrl, env) {
  let url = new URL(rawUrl);
  if (url.protocol !== 'https:' || !hostAllowed(url.hostname, env.AUDIO_SOURCE_HOSTS)) {
    throw new Error('Firecrawl returned an audio URL on an unapproved host.');
  }
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await fetch(url, {
      redirect: 'manual',
      headers: { accept: 'audio/*' },
      signal: AbortSignal.timeout(60000)
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      if (!location || attempt === 2) throw new Error('Audio redirect limit reached.');
      url = new URL(location, url);
      if (url.protocol !== 'https:' || !hostAllowed(url.hostname, env.AUDIO_SOURCE_HOSTS)) {
        throw new Error('Audio redirect host is not approved.');
      }
      continue;
    }
    return readAudio(response, 'Firecrawl');
  }
  throw new Error('Firecrawl audio was unavailable.');
}

async function firecrawl(videoId, env) {
  if (!env.FIRECRAWL_API_KEY) throw new Error('Firecrawl fallback is not configured (optional API key).');
  const response = await fetch('https://api.firecrawl.dev/v2/scrape', {
    method: 'POST',
    headers: {
      authorization: 'Bearer ' + env.FIRECRAWL_API_KEY,
      'content-type': 'application/json'
    },
    body: JSON.stringify({ url: youtubeUrl(videoId), formats: ['audio'] }),
    signal: AbortSignal.timeout(210000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.success === false) {
    throw new Error(data.error || data.message || 'Firecrawl HTTP ' + response.status);
  }
  const audioUrl = data?.data?.audio || data?.audio;
  if (typeof audioUrl !== 'string') throw new Error('Firecrawl returned no audio URL.');
  return fetchFirecrawlAudio(audioUrl, env);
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
      ['Samplecut', () => samplecut(videoId, env)],
      ['Firecrawl', () => firecrawl(videoId, env)]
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
        error: 'Audio extraction failed. Samplecut was tried first; Firecrawl is an optional fallback.',
        providersTried
      }, 422, allowedOrigin);
    }

    let primaryError = null;
    try {
      const result = await env.AI.run(MODEL, { audio: toBase64(audio), task: 'transcribe' });
      if (typeof result?.text !== 'string' || !result.text.trim()) {
        throw new Error('Cloudflare Whisper returned no transcript.');
      }
      return json({
        ok: true,
        videoId,
        transcript: result.text,
        segments: Array.isArray(result.segments) ? result.segments : [],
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
