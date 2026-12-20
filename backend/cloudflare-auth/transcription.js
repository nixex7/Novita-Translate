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


export async function transcribeYouTubeVideo(request, env, user) {
  if (!env.AI) return json({ error: "Cloudflare Workers AI binding is not configured." }, 503);
  const payload = await request.json().catch(() => null);
  const videoId = String(payload?.videoId || "").trim();
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    return json({ error: "A valid YouTube video ID is required." }, 400);
  }
  if (!env.AUDIO_RESOLVER_URL || !env.AUDIO_RESOLVER_TOKEN) {
    return json({
      error: "No authorized audio source is configured. Whisper needs audio bytes; a YouTube video ID alone is not an audio source.",
      code: "AUDIO_SOURCE_NOT_CONFIGURED"
    }, 503);
  }
  if (!env.AUDIO_SOURCE_HOSTS) {
    return json({ error: "No approved audio delivery hosts are configured.", code: "AUDIO_HOSTS_NOT_CONFIGURED" }, 503);
  }

  try {
    const audioUrl = await resolveAuthorizedAudio(videoId, env);
    const audio = await fetchApprovedAudio(audioUrl, env.AUDIO_SOURCE_HOSTS);
    const result = await runWhisper(audio, env);
    return json({ ...result, videoId, provider: "cloudflare-whisper", audioSource: "authorized-resolver" });
  } catch (error) {
    return json({
      error: "Could not obtain authorized audio or transcribe this video.",
      detail: error.message,
      code: "AUDIO_SOURCE_OR_TRANSCRIPTION_FAILED"
    }, 422);
  }
}
