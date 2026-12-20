const MODEL = "@cf/openai/whisper-large-v3-turbo";
const MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED_TYPES = new Set([
  "audio/mpeg", "audio/mp3", "audio/mp4", "audio/m4a", "audio/wav",
  "audio/x-wav", "audio/webm", "audio/ogg", "audio/flac", "video/mp4"
]);

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json" }
});

function allowedHost(host, configured) {
  return configured.split(",").map(x => x.trim().toLowerCase()).filter(Boolean)
    .some(entry => host === entry || (entry.startsWith("*.") && host.endsWith(entry.slice(1)) && host !== entry.slice(2)));
}

function encodeBase64(bytes) {
  let binary = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

async function fetchApprovedAudio(rawUrl, configuredHosts) {
  let url;
  try { url = new URL(rawUrl); } catch { throw new Error("Invalid audio URL."); }
  if (url.protocol !== "https:" || url.username || url.password || url.port && url.port !== "443") {
    throw new Error("Only public HTTPS audio URLs on the standard port are accepted.");
  }
  if (!allowedHost(url.hostname.toLowerCase(), configuredHosts || "")) {
    throw new Error("This audio source is not approved by the server administrator.");
  }

  for (let hop = 0; hop <= 2; hop++) {
    const response = await fetch(url.toString(), { redirect: "manual", headers: { accept: "audio/*,video/mp4" } });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location || hop === 2) throw new Error("Audio source redirected too many times.");
      url = new URL(location, url);
      if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443") ||
          !allowedHost(url.hostname.toLowerCase(), configuredHosts || "")) {
        throw new Error("Audio source redirected to a non-approved host.");
      }
      continue;
    }
    if (!response.ok) throw new Error("Audio source returned HTTP " + response.status + ".");
    const type = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (!ALLOWED_TYPES.has(type)) throw new Error("The approved source did not return a supported audio format.");
    const declared = Number(response.headers.get("content-length") || 0);
    if (declared > MAX_BYTES) throw new Error("Audio file exceeds the 10 MB processing limit.");
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (!bytes.length || bytes.length > MAX_BYTES) throw new Error("Audio file is empty or exceeds the 10 MB processing limit.");
    return { bytes, type };
  }
  throw new Error("Could not resolve the approved audio source.");
}

export async function transcribeApprovedAudio(request, env, user) {
  if (!env.AI) return json({ error: "Cloudflare Workers AI binding is not configured." }, 503);
  if (!env.AUDIO_SOURCE_HOSTS) return json({ error: "No approved audio source hosts are configured." }, 503);
  const payload = await request.json().catch(() => null);
  const audioUrl = String(payload?.audioUrl || "").trim();
  if (!audioUrl || audioUrl.length > 2048) return json({ error: "Provide a valid approved audioUrl." }, 400);

  let audio;
  try {
    audio = await fetchApprovedAudio(audioUrl, env.AUDIO_SOURCE_HOSTS);
  } catch (error) {
    return json({ error: error.message }, 422);
  }

  try {
    const result = await env.AI.run(MODEL, {
      audio: encodeBase64(audio.bytes),
      task: "transcribe"
    });
    if (!result || typeof result.text !== "string") throw new Error("Whisper returned an invalid response.");
    return json({
      ok: true,
      model: MODEL,
      transcript: result.text,
      segments: Array.isArray(result.segments) ? result.segments : [],
      vtt: typeof result.vtt === "string" ? result.vtt : null
    });
  } catch (error) {
    return json({ error: "Transcription failed.", detail: error.message }, 502);
  }
}


async function resolveAuthorizedAudio(videoId, env) {
  const endpoint = String(env.AUDIO_RESOLVER_URL || "").trim();
  const secret = String(env.AUDIO_RESOLVER_TOKEN || "");
  if (!endpoint || !secret) {
    throw new Error("No authorized YouTube audio resolver is configured on this Worker.");
  }
  let resolverUrl;
  try { resolverUrl = new URL(endpoint); } catch { throw new Error("The configured audio resolver URL is invalid."); }
  if (resolverUrl.protocol !== "https:" || resolverUrl.username || resolverUrl.password) {
    throw new Error("The configured audio resolver must use public HTTPS.");
  }
  const response = await fetch(resolverUrl.toString(), {
    method: "POST",
    redirect: "error",
    headers: {
      "content-type": "application/json",
      "authorization": "Bearer " + secret,
      "accept": "application/json"
    },
    body: JSON.stringify({ videoId })
  });
  if (!response.ok) throw new Error("The authorized audio resolver returned HTTP " + response.status + ".");
  const data = await response.json().catch(() => null);
  const audioUrl = String(data?.audioUrl || "").trim();
  if (!audioUrl || audioUrl.length > 2048) throw new Error("The authorized resolver did not return a valid audioUrl.");
  return audioUrl;
}

async function runWhisper(audio, env) {
  const result = await env.AI.run(MODEL, {
    audio: encodeBase64(audio.bytes),
    task: "transcribe"
  });
  if (!result || typeof result.text !== "string") throw new Error("Whisper returned an invalid response.");
  return {
    ok: true,
    model: MODEL,
    transcript: result.text,
    segments: Array.isArray(result.segments) ? result.segments : [],
    vtt: typeof result.vtt === "string" ? result.vtt : null
  };
}



const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function fetchTornadoAudio(videoId, env) {
  const key = String(env.TORNADO_API_KEY || "").trim();
  if (!key) throw new Error("Tornado audio provider is not configured.");
  const videoUrl = "https://www.youtube.com/watch?v=" + encodeURIComponent(videoId);
  const created = await fetch("https://api.tornadoapi.io/jobs", {
    method: "POST",
    redirect: "error",
    headers: { "x-api-key": key, "content-type": "application/json", "accept": "application/json" },
    body: JSON.stringify({ url: videoUrl, audio_only: true, format: "m4a" })
  });
  const jobData = await created.json().catch(() => null);
  if (!created.ok) throw new Error("Tornado could not start the audio job (HTTP " + created.status + ").");
  const jobId = String(jobData?.job_id || jobData?.id || "").trim();
  if (!jobId) throw new Error("Tornado did not return a job ID.");

  let job = null;
  for (let attempt = 0; attempt < 15; attempt++) {
    if (attempt) await sleep(2000);
    const statusResponse = await fetch("https://api.tornadoapi.io/jobs/" + encodeURIComponent(jobId), {
      headers: { "x-api-key": key, "accept": "application/json" },
      redirect: "error"
    });
    job = await statusResponse.json().catch(() => null);
    if (!statusResponse.ok) throw new Error("Tornado job status failed (HTTP " + statusResponse.status + ").");
    const status = String(job?.status || job?.state || "").toLowerCase();
    if (["completed", "complete", "succeeded", "success"].includes(status)) break;
    if (["failed", "error", "cancelled", "canceled", "warning"].includes(status)) {
      throw new Error("Tornado could not access this video: " + String(job?.error || job?.message || status));
    }
    if (attempt === 14) throw new Error("Tornado audio job is still processing; try this video again shortly.");
  }

  const audioUrl = String(job?.s3_url || job?.audio_url || job?.file_url || job?.url || "").trim();
  if (!audioUrl) throw new Error("Tornado completed but did not return a downloadable audio file URL.");
  return fetchApprovedAudio(audioUrl, env.AUDIO_SOURCE_HOSTS);
}

function parseVttSegments(vtt) {
  const lines = String(vtt || "").replace(/^\\uFEFF/, "").split(/\\r?\\n/);
  const segments = [];
  const stamp = /(?:(\\d{2,}):)?(\\d{2}):(\\d{2})[.,](\\d{3})/;
  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(/(\\d{2,}:)?\\d{2}:\\d{2}[.,]\\d{3}\\s+-->\\s+(\\d{2,}:)?\\d{2}:\\d{2}[.,]\\d{3}/);
    if (!match) continue;
    const times = lines[i].match(/\\d{2,}:\\d{2}:\\d{2}[.,]\\d{3}|\\d{2}:\\d{2}[.,]\\d{3}/g);
    if (!times || times.length < 2) continue;
    const toSeconds = value => {
      const parts = value.replace(",", ".").split(":").map(Number);
      const ms = parts.pop();
      const sec = parts.pop();
      const min = parts.pop();
      const hour = parts.length ? parts.pop() : 0;
      return hour * 3600 + min * 60 + sec + ms / 1000;
    };
    const text = [];
    for (i++; i < lines.length && lines[i].trim(); i++) {
      if (!/^(WEBVTT|NOTE|STYLE|REGION)/i.test(lines[i])) text.push(lines[i].replace(/<[^>]+>/g, "").trim());
    }
    const content = text.join(" ").trim();
    if (content) segments.push({ start: toSeconds(times[0]), end: toSeconds(times[1]), text: content });
  }
  return segments;
}



async function transcribeWithWordcab(videoId, env) {
  const key = String(env.WORDCAB_API_KEY || "").trim();
  if (!key) throw new Error("Wordcab transcription fallback is not configured.");
  const sourceUrl = "https://www.youtube.com/watch?v=" + encodeURIComponent(videoId);
  const startUrl = new URL("https://wordcab.com/api/v1/transcribe");
  startUrl.searchParams.set("url_type", "youtube");
  startUrl.searchParams.set("url", sourceUrl);
  startUrl.searchParams.set("display_name", "Novita-" + videoId);
  const started = await fetch(startUrl.toString(), {
    method: "POST",
    headers: { authorization: "Bearer " + key, accept: "application/json" },
    redirect: "error"
  });
  const job = await started.json().catch(() => null);
  if (!started.ok) throw new Error("Wordcab could not start transcription (HTTP " + started.status + ").");
  const jobName = String(job?.job_name || job?.job?.job_name || "").trim();
  const transcriptId = String(job?.transcript_id || job?.transcript?.id || "").trim();
  if (!jobName) throw new Error("Wordcab did not return a job name.");

  let completedTranscriptId = transcriptId;
  let jobState = null;
  for (let attempt = 0; attempt < 18; attempt++) {
    if (attempt) await sleep(5000);
    const statusResponse = await fetch("https://wordcab.com/api/v1/jobs/" + encodeURIComponent(jobName), {
      headers: { authorization: "Bearer " + key, accept: "application/json" },
      redirect: "error"
    });
    const statusData = await statusResponse.json().catch(() => null);
    if (!statusResponse.ok) throw new Error("Wordcab job lookup failed (HTTP " + statusResponse.status + ").");
    jobState = String(statusData?.status || statusData?.state || statusData?.job?.status || "").toLowerCase();
    completedTranscriptId = String(statusData?.transcript_id || statusData?.transcript?.id || completedTranscriptId).trim();
    if (["completed", "complete", "succeeded", "success", "finished"].includes(jobState)) break;
    if (["failed", "error", "cancelled", "canceled"].includes(jobState)) {
      throw new Error("Wordcab transcription failed: " + String(statusData?.error || statusData?.message || jobState));
    }
    if (attempt === 17) throw new Error("Wordcab transcription is still processing. Try this video again shortly.");
  }
  if (!completedTranscriptId) throw new Error("Wordcab completed without a transcript ID.");
  const transcriptResponse = await fetch("https://wordcab.com/api/v1/transcripts/" + encodeURIComponent(completedTranscriptId), {
    headers: { authorization: "Bearer " + key, accept: "application/json" },
    redirect: "error"
  });
  const transcript = await transcriptResponse.json().catch(() => null);
  if (!transcriptResponse.ok) throw new Error("Wordcab transcript retrieval failed (HTTP " + transcriptResponse.status + ").");
  const sourceSegments = Array.isArray(transcript?.utterances) ? transcript.utterances :
    Array.isArray(transcript?.segments) ? transcript.segments : [];
  const segments = sourceSegments.map(item => ({
    start: Number(item.start ?? item.start_time),
    end: Number(item.end ?? item.end_time),
    text: String(item.text || item.transcript || "").trim()
  })).filter(item => Number.isFinite(item.start) && Number.isFinite(item.end) && item.end > item.start && item.text);
  if (!segments.length) throw new Error("Wordcab returned a transcript without usable timestamps.");
  return {
    ok: true,
    model: "Wordcab",
    provider: "wordcab",
    transcript: String(transcript?.text || segments.map(x => x.text).join(" ")),
    segments
  };
}

async function transcribeWithWyzie(videoId, env) {
  const key = String(env.WYZIE_API_KEY || "").trim();
  if (!key) throw new Error("Wyzie transcription fallback is not configured.");
  const videoUrl = "https://www.youtube.com/watch?v=" + encodeURIComponent(videoId);
  const probeUrl = "https://sub.wyzie.io/transcribe/url/probe?url=" + encodeURIComponent(videoUrl);
  const probeResponse = await fetch(probeUrl, {
    headers: { authorization: "Bearer " + key, accept: "application/json" },
    redirect: "error"
  });
  const probe = await probeResponse.json().catch(() => null);
  if (!probeResponse.ok) throw new Error("Wyzie availability check failed (HTTP " + probeResponse.status + ").");
  if (!probe?.supported) throw new Error("Wyzie cannot access this video: " + String(probe?.reason || "unsupported source"));
  const started = await fetch("https://sub.wyzie.io/transcribe/url", {
    method: "POST",
    headers: {
      authorization: "Bearer " + key,
      "content-type": "application/json",
      accept: "application/json",
      "idempotency-key": "novita-" + crypto.randomUUID().replace(/-/g, "")
    },
    body: JSON.stringify({ url: videoUrl, format: "vtt" }),
    redirect: "error"
  });
  const job = await started.json().catch(() => null);
  if (!started.ok) throw new Error("Wyzie could not start transcription (HTTP " + started.status + ").");
  const jobId = String(job?.jobId || job?.id || "").trim();
  if (!jobId) throw new Error("Wyzie did not return a transcription job ID.");

  for (let attempt = 0; attempt < 18; attempt++) {
    if (attempt) await sleep(5000);
    const result = await fetch("https://sub.wyzie.io/transcribe/" + encodeURIComponent(jobId), {
      headers: { authorization: "Bearer " + key, accept: "text/vtt,application/json" },
      redirect: "error"
    });
    if (result.status === 202) continue;
    if (!result.ok) throw new Error("Wyzie transcription result failed (HTTP " + result.status + ").");
    const vtt = await result.text();
    const segments = parseVttSegments(vtt);
    if (!segments.length) throw new Error("Wyzie completed, but returned no timed lyric segments.");
    return {
      ok: true,
      model: "Wyzie Transcribe",
      provider: "wyzie",
      transcript: segments.map(x => x.text).join(" "),
      segments,
      vtt,
      estimatedRequests: Number(probe.estimateRequests || job.estimateRequests || 0)
    };
  }
  throw new Error("Wyzie transcription is still processing. Try this video again shortly.");
}

export async function transcribeYouTubeVideo(request, env, user) {
  if (!env.AI) return json({ error: "Cloudflare Workers AI binding is not configured." }, 503);
  if (!env.AUDIO_SOURCE_HOSTS) return json({ error: "No approved audio source hosts are configured." }, 503);
  const payload = await request.json().catch(() => null);
  const videoId = String(payload?.videoId || "").trim();
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return json({ error: "A valid YouTube video ID is required." }, 400);

  const failures = [];
  const resolverConfigured = Boolean(env.AUDIO_RESOLVER_URL && env.AUDIO_RESOLVER_TOKEN);
  const tornadoConfigured = Boolean(env.TORNADO_API_KEY);
  if (resolverConfigured) {
    try {
      const audioUrl = await resolveAuthorizedAudio(videoId, env);
      const audio = await fetchApprovedAudio(audioUrl, env.AUDIO_SOURCE_HOSTS);
      const result = await runWhisper(audio, env);
      return json({ ...result, videoId, provider: "cloudflare-whisper" });
    } catch (error) { failures.push("Authorized resolver/Whisper: " + error.message); }
  }
  if (tornadoConfigured) {
    try {
      const audio = await fetchTornadoAudio(videoId, env);
      const result = await runWhisper(audio, env);
      return json({ ...result, videoId, provider: "tornado+cloudflare-whisper" });
    } catch (error) { failures.push("Tornado audio/Whisper: " + error.message); }
  }
  if (env.WORDCAB_API_KEY) {
    try {
      const result = await transcribeWithWordcab(videoId, env);
      return json({ ...result, videoId });
    } catch (error) { failures.push("Wordcab: " + error.message); }
  }
  if (env.WYZIE_API_KEY) {
    try {
      const result = await transcribeWithWyzie(videoId, env);
      return json({ ...result, videoId });
    } catch (error) { failures.push("Wyzie: " + error.message); }
  }
  const configured = [resolverConfigured, tornadoConfigured, Boolean(env.WORDCAB_API_KEY), Boolean(env.WYZIE_API_KEY)].some(Boolean);
  return json({
    error: configured
      ? "No configured provider could process this video."
      : "No audio or transcription provider is configured on this Worker.",
    providersTried: failures,
    setup: [
      "Configure TORNADO_API_KEY for authorized YouTube audio delivery to Cloudflare Whisper.",
      "Configure WORDCAB_API_KEY for Wordcab YouTube URL transcription.",
      "Configure WYZIE_API_KEY for the paid YouTube URL transcription fallback.",
      "Alternatively configure AUDIO_RESOLVER_URL, AUDIO_RESOLVER_TOKEN and AUDIO_SOURCE_HOSTS for an authorized direct-audio provider."
    ]
  }, configured ? 422 : 503);
}
