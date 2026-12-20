const MODEL = "@cf/openai/whisper-large-v3-turbo";
const MAX_BYTES = 10 * 1024 * 1024;
const AUDIO_TYPES = new Set([
  "audio/mpeg", "audio/mp3", "audio/mp4", "audio/m4a", "audio/wav",
  "audio/x-wav", "audio/webm", "audio/ogg", "audio/flac"
]);
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json" }
});

function hostAllowed(host, configured) {
  return String(configured || "").split(",").map(x => x.trim().toLowerCase()).filter(Boolean)
    .some(entry => host === entry || (entry.startsWith("*.") && host.endsWith(entry.slice(1)) && host !== entry.slice(2)));
}
function encodeBase64(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}
function validateHttpsUrl(rawUrl) {
  let url;
  try { url = new URL(rawUrl); } catch { throw new Error("Provider did not return a valid audio URL."); }
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) {
    throw new Error("Audio provider returned a non-public HTTPS URL.");
  }
  return url;
}
async function readAudioResponse(response, label) {
  if (!response.ok) throw new Error(label + " returned HTTP " + response.status + ".");
  const type = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (!AUDIO_TYPES.has(type)) throw new Error(label + " did not return a supported audio MIME type (" + (type || "missing") + ").");
  const lengthHeader = response.headers.get("content-length");
  const declared = lengthHeader === null ? 0 : Number(lengthHeader);
  if (lengthHeader !== null && (!Number.isFinite(declared) || declared < 0)) {
    throw new Error(label + " returned an invalid Content-Length header.");
  }
  if (declared > MAX_BYTES) throw new Error("Audio exceeds the 10 MB Cloudflare Whisper input limit.");
  if (!response.body) throw new Error(label + " returned an empty audio body.");
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BYTES) {
        await reader.cancel("Audio exceeds the 10 MB limit.");
        throw new Error("Audio exceeds the 10 MB Cloudflare Whisper input limit.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (!total) throw new Error("Audio is empty.");
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return { bytes, type };
}
async function fetchAudioUrl(rawUrl, allowedHosts, label) {
  let url = validateHttpsUrl(rawUrl);
  if (!hostAllowed(url.hostname.toLowerCase(), allowedHosts)) {
    throw new Error(label + " returned a download host that is not allowlisted: " + url.hostname);
  }
  for (let hop = 0; hop <= 2; hop++) {
    const response = await fetch(url.toString(), {
      redirect: "manual",
      headers: { accept: "audio/*" },
      signal: AbortSignal.timeout(60000)
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location || hop === 2) throw new Error(label + " audio URL redirected too many times.");
      url = validateHttpsUrl(new URL(location, url).toString());
      if (!hostAllowed(url.hostname.toLowerCase(), allowedHosts)) {
        throw new Error(label + " redirected to a host that is not allowlisted: " + url.hostname);
      }
      continue;
    }
    return await readAudioResponse(response, label);
  }
  throw new Error(label + " could not deliver audio.");
}
async function fetchApprovedAudio(rawUrl, configuredHosts) {
  return fetchAudioUrl(rawUrl, configuredHosts, "Approved audio source");
}
async function readJsonBody(request) {
  const length = request.headers.get("content-length");
  if (length !== null && (!/^\\d+$/.test(length) || Number(length) > 8192)) return null;
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > 8192) { await reader.cancel(); return null; }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try { return JSON.parse(new TextDecoder().decode(bytes)); } catch { return null; }
}

function youtubeUrl(videoId) {
  return "https://www.youtube.com/watch?v=" + encodeURIComponent(videoId);
}

async function fromFirecrawl(videoId, env) {
  const headers = { "content-type": "application/json", accept: "application/json" };
  if (env.FIRECRAWL_API_KEY) headers.authorization = "Bearer " + env.FIRECRAWL_API_KEY;
  const response = await fetch("https://api.firecrawl.dev/v2/scrape", {
    method: "POST", headers,
    body: JSON.stringify({ url: youtubeUrl(videoId), formats: ["audio"] }),
    signal: AbortSignal.timeout(210000)
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload?.success === false) {
    throw new Error("Firecrawl extraction failed (HTTP " + response.status + "): " +
      String(payload?.error || payload?.message || "No audio result."));
  }
  const audioUrl = payload?.data?.audio || payload?.audio;
  if (typeof audioUrl !== "string" || !audioUrl) throw new Error("Firecrawl did not return data.audio.");
  return await fetchAudioUrl(audioUrl, "storage.googleapis.com,storage.cloud.google.com", "Firecrawl");
}

async function fromSamplecut(videoId, env) {
  const headers = {
    "content-type": "application/json",
    "x-client-name": "Novita-Translate",
    accept: "audio/mpeg,audio/wav,application/json"
  };
  if (env.SAMPLECUT_API_KEY) headers.authorization = "Bearer " + env.SAMPLECUT_API_KEY;
  const body = JSON.stringify({ url: youtubeUrl(videoId), format: "mp3", response: "file" });

  for (let attempt = 1; attempt <= 3; attempt++) {
    const response = await fetch("https://api.samplecut.app/v1/downloads", {
      method: "POST",
      headers,
      body,
      signal: AbortSignal.timeout(210000)
    });
    const type = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (AUDIO_TYPES.has(type)) return await readAudioResponse(response, "Samplecut");

    const payload = await response.json().catch(() => null);
    if (response.ok) throw new Error("Samplecut returned an unexpected response (" + (type || "missing content type") + ").");
    const failure = payload?.error || {};
    const code = String(failure.code || "request_failed");
    const message = String(failure.message || ("HTTP " + response.status));
    const retryable = failure.retryable === true;
    if (!retryable || attempt === 3) {
      throw new Error("Samplecut " + code + ": " + message + (retryable ? " (retry limit reached)" : ""));
    }
    const retryAfter = Number(response.headers.get("retry-after") || failure.retry_after || 0);
    if (!Number.isFinite(retryAfter) || retryAfter <= 0 || retryAfter > 12) {
      throw new Error("Samplecut " + code + ": " + message + ". Retry-After is " + (retryAfter || "not supplied") + " seconds; automatic retry stopped.");
    }
    await new Promise(resolve => setTimeout(resolve, retryAfter * 1000));
  }
  throw new Error("Samplecut retry limit reached.");
}

function parseVtt(vtt) {
  if (typeof vtt !== "string") return [];
  const lines = vtt.split(/\r?\n/);
  const segments = [];
  const stamp = /^(?:(\d{2}):)?(\d{2}):(\d{2})[.,](\d{3})\s+-->\s+(?:(\d{2}):)?(\d{2}):(\d{2})[.,](\d{3})/;
  const seconds = (h, m, sec, ms) => Number(h || 0) * 3600 + Number(m) * 60 + Number(sec) + Number(ms) / 1000;
  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].trim().match(stamp);
    if (!match) continue;
    const textLines = [];
    for (let j = i + 1; j < lines.length && lines[j].trim(); j++) textLines.push(lines[j].trim());
    const text = textLines.join(" ").replace(/<[^>]*>/g, "").trim();
    const start = seconds(match[1], match[2], match[3], match[4]);
    const end = seconds(match[5], match[6], match[7], match[8]);
    if (text && Number.isFinite(start) && Number.isFinite(end) && end > start) {
      segments.push({ start, end, text });
    }
  }
  return segments;
}

async function runWhisper(audio, env) {
  const result = await env.AI.run(MODEL, { audio: encodeBase64(audio.bytes), task: "transcribe" });
  if (!result || typeof result.text !== "string") throw new Error("Whisper returned an invalid response.");
  const vtt = typeof result.vtt === "string" ? result.vtt : null;
  const segments = Array.isArray(result.segments) && result.segments.length
    ? result.segments : parseVtt(vtt);
  return { ok: true, model: MODEL, transcript: result.text, segments, vtt };
}

export async function transcribeApprovedAudio(request, env, user) {
  if (!env.AI) return json({ error: "Cloudflare Workers AI binding is not configured." }, 503);
  const payload = await readJsonBody(request);
  const audioUrl = String(payload?.audioUrl || "").trim();
  if (!audioUrl || audioUrl.length > 2048) return json({ error: "Provide a valid approved audioUrl." }, 400);
  let audio;
  try { audio = await fetchApprovedAudio(audioUrl, env.AUDIO_SOURCE_HOSTS); }
  catch (error) { return json({ error: error.message }, 422); }
  try { return json(await runWhisper(audio, env)); }
  catch (error) { return json({ error: "Transcription failed.", detail: error.message }, 502); }
}

export async function transcribeYouTubeVideo(request, env, user) {
  if (!env.AI) return json({ error: "Cloudflare Workers AI binding is not configured." }, 503);
  const payload = await request.json().catch(() => null);
  const videoId = String(payload?.videoId || "").trim();
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return json({ error: "A valid YouTube video ID is required." }, 400);

  // Samplecut is the primary audio source to avoid waiting on Firecrawl first.
  // Firecrawl remains available as a fallback if Samplecut cannot provide audio.
  const providers = [
    ["Samplecut", () => fromSamplecut(videoId, env)],
    ["Firecrawl", () => fromFirecrawl(videoId, env)]
  ];
  const providersTried = [];
  let audio = null;
  let audioSource = "";
  for (const [name, extract] of providers) {
    try {
      audio = await extract();
      audioSource = name;
      break;
    } catch (error) {
      providersTried.push(name + ": " + String(error?.message || error));
    }
  }
  if (!audio) {
    return json({
      error: "All configured audio extraction providers failed. No transcription was started.",
      code: "ALL_AUDIO_PROVIDERS_FAILED",
      providersTried
    }, 422);
  }
  try {
    const result = await runWhisper(audio, env);
    return json({ ...result, videoId, provider: "cloudflare-whisper", audioSource, providersTried });
  } catch (error) {
    return json({
      error: "Audio was obtained from " + audioSource + ", but Cloudflare Whisper failed.",
      detail: String(error?.message || error),
      code: "WHISPER_TRANSCRIPTION_FAILED",
      audioSource,
      providersTried
    }, 502);
  }
}
