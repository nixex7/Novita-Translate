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
  const tokens = value => normalize(value).split(/\s+/).filter(Boolean);

  const root = document.createElement("div");
  root.id = "novita-autosync";
  root.innerHTML = "<button id='novita-auto-toggle' type='button' aria-expanded='false'>♪ Auto-sync lyrics</button>" +
    "<section id='novita-auto-panel' hidden>" +
    "<header><strong>Novita · Auto-sync Lyrics</strong><button id='novita-auto-close' type='button' aria-label='Close'>×</button></header>" +
    "<p id='novita-auto-video'></p><label for='novita-auto-input'>Paste original lyrics</label>" +
    "<textarea id='novita-auto-input' rows='7' placeholder='Paste one lyric line per row…'></textarea>" +
    "<button id='novita-auto-transcribe' type='button'>Find audio and synchronize lyrics</button>" +
    "<p id='novita-auto-status' role='status'>The Worker will try Firecrawl, Samplecut, and RapidAPI in order, then send the audio to Cloudflare Whisper. Sign in and configure your Worker first.</p>" +
    "<div id='novita-auto-preview'></div></section>";
  document.documentElement.appendChild(root);

  const $ = id => root.querySelector("#" + id);
  let syncedLines = [];
  let syncedVideoId = "";
  let overlay = null;
  let currentVideo = null;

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
  };

  function alignLyrics(lyrics, segments) {
    const usable = segments.filter(s => Number.isFinite(Number(s.start)) &&
      Number.isFinite(Number(s.end)) && typeof s.text === "string" && normalize(s.text));
    const aligned = [];
    let cursor = 0;
    for (const line of lyrics) {
      const wanted = tokens(line);
      if (wanted.length < 2) continue;
      let best = null;
      for (let i = cursor; i < Math.min(usable.length, cursor + 18); i++) {
        let combined = "";
        for (let j = i; j < Math.min(usable.length, i + 4); j++) {
          combined += " " + normalize(usable[j].text);
          const heard = new Set(tokens(combined));
          const overlap = wanted.filter(t => heard.has(t)).length / wanted.length;
          if (!best || overlap > best.score) best = { score: overlap, start: Number(usable[i].start), end: Number(usable[j].end), next: j + 1 };
          if (overlap >= 0.82) break;
        }
        if (best && best.score >= 0.82) break;
      }
      if (best && best.score >= 0.58) {
        aligned.push({ text: line, start: best.start, end: Math.max(best.end, best.start + 1.2), confidence: best.score });
        cursor = best.next;
      }
    }
    return aligned;
  }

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
    for (const line of lines.slice(0, 12)) {
      const item = document.createElement("div");
      const time = document.createElement("time");
      time.textContent = line.start.toFixed(1) + "s";
      const label = document.createElement("span");
      label.textContent = line.text;
      item.append(time, label);
      preview.appendChild(item);
    }
  }

  async function transcribe() {
    const videoId = getVideoId();
    const lyrics = $("novita-auto-input").value.split(/\r?\n/).map(clean).filter(Boolean);
    if (!videoId) return setStatus("No YouTube video is detected.");
    if (!lyrics.length) return setStatus("Paste the original lyrics first.");
    const button = $("novita-auto-transcribe");
    button.disabled = true;
    setStatus("Trying Firecrawl first, then Samplecut and RapidAPI if needed. The selected audio will be sent to Cloudflare Whisper…");
    try {
      const [settings, local] = await Promise.all([
        chrome.storage.sync.get({ novitaApiBase: "" }),
        chrome.storage.local.get({ novitaAuthToken: "" })
      ]);
      const base = String(settings.novitaApiBase || "").trim().replace(/\/$/, "");
      const token = String(local.novitaAuthToken || "");
      if (!base) throw new Error("Enter your deployed Cloudflare Worker URL in the extension settings.");
      if (!token) throw new Error("Sign in with your verified email in the extension settings first.");
      const response = await fetch(base + "/v1/transcriptions/youtube", {
        method: "POST",
        headers: { "content-type": "application/json", "authorization": "Bearer " + token },
        body: JSON.stringify({ videoId })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) { const failure = new Error(data.error || "Transcription request failed (" + response.status + ")."); failure.providersTried = data.providersTried; throw failure; }
      const matches = alignLyrics(lyrics, Array.isArray(data.segments) ? data.segments : []);
      if (!matches.length) throw new Error("Whisper transcribed the audio, but could not confidently match the pasted lyric lines. No timestamps were invented.");
      if (getVideoId() !== videoId) throw new Error("The YouTube video changed while transcription was running. Try again.");
      syncedLines = matches;
      syncedVideoId = videoId;
      ensureOverlay();
      renderPreview(matches);
      setStatus("Matched " + matches.length + " of " + lyrics.length + " lyric lines using Cloudflare Whisper (audio source: " + (data.audioSource || "unknown") + "). Play the video to see synchronization.");
      if (currentVideo) currentVideo.dispatchEvent(new Event("timeupdate"));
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
  document.addEventListener("yt-navigate-finish", updateVideo);
  window.addEventListener("popstate", updateVideo);
  document.addEventListener("timeupdate", updateOverlay, true);
  document.addEventListener("seeking", updateOverlay, true);
  updateVideo();
})();