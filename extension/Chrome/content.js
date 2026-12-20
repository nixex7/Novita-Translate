(() => {
  if (window.__novitaAutoSyncInstalled) return;
  window.__novitaAutoSyncInstalled = true;

  const clean = value => (value || "").replace(/\s+/g, " ").trim();
  const getVideoId = () => {
    const url = new URL(location.href);
    return url.searchParams.get("v") ||
      (url.pathname.startsWith("/shorts/") ? url.pathname.split("/")[2] : null);
  };
  const normalize = value => clean(value).toLocaleLowerCase()
    .normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const compact = value => normalize(value).replace(/\s+/g, "");
  const hasCjk = value => /[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/u.test(value);
  const tokens = value => normalize(value).split(/\s+/).filter(Boolean);

  const root = document.createElement("div");
  root.id = "novita-autosync";
  root.innerHTML = "<button id='novita-auto-toggle' type='button' aria-expanded='false'>♪ Auto-sync lyrics</button>" +
    "<section id='novita-auto-panel' hidden>" +
    "<header><strong>Novita · Auto-sync Lyrics</strong><button id='novita-auto-close' type='button' aria-label='Close'>×</button></header>" +
    "<p id='novita-auto-video'></p>" +
    "<button id='novita-auto-transcribe' type='button'>Transcribe audio with Whisper</button>" +
    "<button id='novita-auto-retry' type='button' disabled>Show Whisper lyrics again</button>" +
    "<p id='novita-auto-status' role='status'>Samplecut audio will be sent to Cloudflare Whisper; Firecrawl is the fallback. Sign in and configure your Worker first.</p>" +
    "<div id='novita-auto-preview'></div><details id='novita-auto-transcript' hidden><summary>Show full Whisper transcript</summary><pre id='novita-auto-transcript-text'></pre></details></section>";
  document.documentElement.appendChild(root);

  const $ = id => root.querySelector("#" + id);
  let syncedLines = [];
  let syncedVideoId = "";
  let overlay = null;
  let currentVideo = null;
  let lastTranscription = null;

  const updateVideo = () => {
    const id = getVideoId();
    $("novita-auto-video").textContent = id ? "Detected YouTube video: " + id : "Waiting for a YouTube video…";
    if (id !== syncedVideoId) clearSync();
  };
  const setStatus = message => { $("novita-auto-status").textContent = message; };
  const clearSync = () => {
    syncedLines = [];
    syncedVideoId = "";
    if (overlay) overlay.textContent = "";
    $("novita-auto-preview").replaceChildren();
    $("novita-auto-transcript").hidden = true;
    $("novita-auto-retry").disabled = true;
    lastTranscription = null;
  };

  function ensureOverlay() {
    const player = document.querySelector(".html5-video-player");
    if (!player) return null;
    if (!overlay || !player.contains(overlay)) {
      overlay = document.createElement("div");
      overlay.id = "novita-synced-lyric-overlay";
      player.appendChild(overlay);
    }
    currentVideo = player.querySelector("video");
    return overlay;
  }

  function renderPreview(lines) {
    const preview = $("novita-auto-preview");
    preview.replaceChildren();
    for (const line of lines.slice(0, 20)) {
      const item = document.createElement("div");
      const time = document.createElement("time");
      time.textContent = line.start.toFixed(1) + "s";
      const label = document.createElement("span");
      label.textContent = line.text;
      item.append(time, label);
      preview.appendChild(item);
    }
  }

  function renderTranscript(data) {
    const details = $("novita-auto-transcript");
    const transcript = $("novita-auto-transcript-text");
    transcript.textContent = typeof data.transcript === "string" && data.transcript.trim()
      ? data.transcript : "Whisper did not return a readable transcript.";
    details.hidden = false;
  }

  function displayWhisperLyrics() {
    if (!lastTranscription) return;
    const data = lastTranscription;
    const videoId = getVideoId();
    if (videoId !== data.videoId) return setStatus("The YouTube video changed while transcription was running. Try again.");
    const segments = Array.isArray(data.segments) ? data.segments : [];
    const lines = segments
      .filter(segment =>
        typeof segment.text === "string" &&
        segment.text.trim() &&
        Number.isFinite(Number(segment.start)) &&
        Number.isFinite(Number(segment.end)) &&
        Number(segment.end) > Number(segment.start)
      )
      .map(segment => ({
        text: clean(segment.text),
        start: Number(segment.start),
        end: Number(segment.end),
        timingMethod: "whisper-native"
      }));
    if (!lines.length) {
      syncedLines = [];
      syncedVideoId = "";
      if (overlay) overlay.textContent = "";
      $("novita-auto-preview").replaceChildren();
      setStatus("Whisper returned a transcript but no timestamped segments. Lyrics cannot be synchronized without Whisper timestamps.");
      return;
    }
    syncedLines = lines;
    syncedVideoId = videoId;
    ensureOverlay();
    renderPreview(lines);
    setStatus("Displaying " + lines.length + " lines transcribed by Whisper with Whisper's original timestamps (audio source: " + (data.audioSource || "unknown") + "). Play the video.");
    if (currentVideo) currentVideo.dispatchEvent(new Event("timeupdate"));
  }

  async function transcribe() {
    const videoId = getVideoId();
    if (!videoId) return setStatus("No YouTube video is detected.");
    const button = $("novita-auto-transcribe");
    button.disabled = true;
    $("novita-auto-retry").disabled = true;
    setStatus("Trying Samplecut first, then Firecrawl if needed. The selected audio will be sent to Cloudflare Whisper…");
    try {
      const result = await chrome.runtime.sendMessage({
        type: "novita:autosync-transcribe",
        videoId
      });
      if (!result?.ok) {
        const failure = new Error(result?.error || "Auto-sync request failed.");
        failure.providersTried = result?.providersTried;
        throw failure;
      }
      lastTranscription = result.data;
      $("novita-auto-transcript").hidden = true;
      $("novita-auto-retry").disabled = false;
      displayWhisperLyrics();
    } catch (error) {
      setStatus((error.message || "Auto-sync could not start.") + (Array.isArray(error.providersTried) && error.providersTried.length ? " Details: " + error.providersTried.join(" · ") : ""));
    } finally {
      button.disabled = false;
    }
  }

  function updateOverlay() {
    if (!syncedLines.length || syncedVideoId !== getVideoId()) return;
    ensureOverlay();
    if (!currentVideo || !overlay) return;
    const t = currentVideo.currentTime;
    let active = null;
    for (let i = 0; i < syncedLines.length; i++) {
      const line = syncedLines[i];
      const next = syncedLines[i + 1];
      const end = next ? Math.max(line.end, next.start) : line.end;
      if (t >= line.start && t < end) { active = line; break; }
    }
    overlay.textContent = active ? active.text : "";
  }

  $("novita-auto-toggle").addEventListener("click", () => {
    const panel = $("novita-auto-panel");
    panel.hidden = !panel.hidden;
    $("novita-auto-toggle").setAttribute("aria-expanded", String(!panel.hidden));
    updateVideo();
  });
  $("novita-auto-close").addEventListener("click", () => {
    $("novita-auto-panel").hidden = true;
    $("novita-auto-toggle").setAttribute("aria-expanded", "false");
  });
  $("novita-auto-transcribe").addEventListener("click", transcribe);
  $("novita-auto-retry").addEventListener("click", displayWhisperLyrics);
  document.addEventListener("yt-navigate-finish", updateVideo);
  window.addEventListener("popstate", updateVideo);
  document.addEventListener("timeupdate", updateOverlay, true);
  document.addEventListener("seeking", updateOverlay, true);
  updateVideo();
})();