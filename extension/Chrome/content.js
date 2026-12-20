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
    "<p id='novita-auto-video'></p><label for='novita-auto-input'>Paste original lyrics</label>" +
    "<textarea id='novita-auto-input' rows='7' placeholder='Paste one lyric line per row…'></textarea>" +
    "<button id='novita-auto-transcribe' type='button'>Find audio and synchronize lyrics</button>" +
    "<button id='novita-auto-retry' type='button' disabled>Retry synchronization</button>" +
    "<p id='novita-auto-status' role='status'>The Worker will try Firecrawl and Samplecut, then send the audio to Cloudflare Whisper. Sign in and configure your Worker first.</p>" +
    "<div id='novita-auto-preview'></div><details id='novita-auto-transcript' hidden><summary>Show Whisper transcript</summary><pre id='novita-auto-transcript-text'></pre></details>" +
    "<div id='novita-auto-comparison'></div></section>";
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
    $("novita-auto-comparison").replaceChildren();
    $("novita-auto-transcript").hidden = true;
    $("novita-auto-retry").disabled = true;
    lastTranscription = null;
  };

  function makeNgrams(value) {
    const chars = Array.from(value);
    if (chars.length < 2) return new Set(chars);
    const grams = new Set();
    for (let i = 0; i < chars.length - 1; i++) grams.add(chars[i] + chars[i + 1]);
    return grams;
  }

  function similarity(original, heard) {
    const a = compact(original);
    const b = compact(heard);
    if (!a || !b) return 0;
    if (a === b) return 1;

    if (hasCjk(a) || hasCjk(b)) {
      const aa = makeNgrams(a);
      const bb = makeNgrams(b);
      let common = 0;
      for (const gram of aa) if (bb.has(gram)) common++;
      const coverage = common / aa.size;
      const dice = (2 * common) / (aa.size + bb.size);
      return coverage * 0.7 + dice * 0.3;
    }

    const aa = new Set(tokens(normalize(original)));
    const bb = new Set(tokens(normalize(heard)));
    let common = 0;
    for (const token of aa) if (bb.has(token)) common++;
    return aa.size ? common / aa.size : 0;
  }

  function alignLyrics(lyrics, segments) {
    const usable = segments.filter(s => Number.isFinite(Number(s.start)) &&
      Number.isFinite(Number(s.end)) && typeof s.text === "string" && compact(s.text) &&
      Number(s.end) > Number(s.start));
    const aligned = [];
    const comparison = [];
    let cursor = 0;

    for (const line of lyrics) {
      if (Array.from(compact(line)).length < 3) {
        comparison.push({ text: line, match: null });
        continue;
      }
      let best = null;
      const searchEnd = Math.min(usable.length, cursor + 36);
      for (let i = cursor; i < searchEnd; i++) {
        let combined = "";
        for (let j = i; j < Math.min(usable.length, i + 8); j++) {
          combined += usable[j].text;
          const score = similarity(line, combined);
          if (!best || score > best.score) {
            best = { score, start: Number(usable[i].start), end: Number(usable[j].end), next: j + 1 };
          }
          if (score >= 0.96) break;
        }
        if (best && best.score >= 0.96) break;
      }

      const threshold = hasCjk(line) ? 0.52 : 0.60;
      if (best && best.score >= threshold) {
        const match = {
          text: line,
          start: best.start,
          end: Math.max(best.end, best.start + 1.2),
          confidence: best.score
        };
        aligned.push(match);
        comparison.push({ text: line, match });
        cursor = best.next;
      } else {
        comparison.push({ text: line, match: null, confidence: best?.score || 0 });
      }
    }
    return { aligned, comparison, segmentCount: usable.length };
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

  function renderComparison(rows) {
    const container = $("novita-auto-comparison");
    container.replaceChildren();
    const heading = document.createElement("strong");
    heading.textContent = "Lyrics comparison";
    container.appendChild(heading);
    for (const row of rows) {
      const item = document.createElement("p");
      const state = document.createElement("span");
      state.textContent = row.match
        ? "Matched · " + row.match.start.toFixed(1) + "s · "
        : "Not matched · ";
      const lyric = document.createElement("span");
      lyric.textContent = row.text;
      item.append(state, lyric);
      container.appendChild(item);
    }
  }

  function applyAlignment() {
    if (!lastTranscription) return;
    const lyrics = $("novita-auto-input").value.split(/\r?\n/).map(clean).filter(Boolean);
    if (!lyrics.length) return setStatus("Paste the original lyrics first.");
    const data = lastTranscription;
    const result = alignLyrics(lyrics, Array.isArray(data.segments) ? data.segments : []);
    renderTranscript(data);
    renderComparison(result.comparison);
    if (!result.aligned.length) {
      syncedLines = [];
      syncedVideoId = "";
      if (overlay) overlay.textContent = "";
      $("novita-auto-preview").replaceChildren();
      setStatus("Whisper transcript is available below, but no lyric lines passed the confidence threshold. No timestamps were invented. You can edit the lyrics and retry without transcribing again.");
      return;
    }
    const videoId = getVideoId();
    if (videoId !== data.videoId) return setStatus("The YouTube video changed while transcription was running. Try again.");
    syncedLines = result.aligned;
    syncedVideoId = videoId;
    ensureOverlay();
    renderPreview(result.aligned);
    setStatus("Matched " + result.aligned.length + " of " + lyrics.length + " lyric lines using Cloudflare Whisper (audio source: " + (data.audioSource || "unknown") + "). Review the comparison below, then play the video.");
    if (currentVideo) currentVideo.dispatchEvent(new Event("timeupdate"));
  }

  async function transcribe() {
    const videoId = getVideoId();
    const lyrics = $("novita-auto-input").value.split(/\r?\n/).map(clean).filter(Boolean);
    if (!videoId) return setStatus("No YouTube video is detected.");
    if (!lyrics.length) return setStatus("Paste the original lyrics first.");
    const button = $("novita-auto-transcribe");
    button.disabled = true;
    $("novita-auto-retry").disabled = true;
    setStatus("Trying Firecrawl first, then Samplecut if needed. The selected audio will be sent to Cloudflare Whisper…");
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
      renderTranscript(lastTranscription);
      $("novita-auto-retry").disabled = false;
      applyAlignment();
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
  $("novita-auto-retry").addEventListener("click", applyAlignment);
  document.addEventListener("yt-navigate-finish", updateVideo);
  window.addEventListener("popstate", updateVideo);
  document.addEventListener("timeupdate", updateOverlay, true);
  document.addEventListener("seeking", updateOverlay, true);
  updateVideo();
})();