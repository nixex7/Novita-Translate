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

  const CJK_VARIANTS = {
    "这":"這","个":"個","们":"們","为":"為","与":"與","发":"發","后":"後","里":"裡","云":"雲",
    "风":"風","过":"過","还":"還","会":"會","来":"來","时":"時","间":"間","说":"說","让":"讓",
    "爱":"愛","见":"見","现":"現","梦":"夢","记":"記","忆":"憶","开":"開","关":"關","听":"聽",
    "写":"寫","声":"聲","乐":"樂","头":"頭","长":"長","东":"東","门":"門","问":"問","国":"國",
    "学":"學","书":"書","车":"車","气":"氣","万":"萬","无":"無","对":"對","当":"當","从":"從",
    "只":"隻","数":"數","话":"話","语":"語","欢":"歡","旧":"舊","该":"該","边":"邊","脸":"臉",
    "远":"遠","亲":"親","尽":"盡","爱":"愛","伤":"傷","泪":"淚","忆":"憶","愿":"願","灯":"燈",
    "静":"靜","听":"聽","断":"斷","续":"續","变":"變","声":"聲","梦":"夢","岁":"歲","尽":"盡",
    "谁":"誰","为":"為","却":"卻","离":"離","别":"別","满":"滿","欢":"歡","过":"過","寻":"尋",
    "尽":"盡","还":"還","应":"應","该":"該","将":"將","样":"樣","万":"萬","种":"種","体":"體",
    "当":"當","点":"點","间":"間","见":"見","实":"實","现":"現","难":"難","惊":"驚","尽":"盡",
    "蜿":"蜿","巷":"巷","场":"場"
  };
  const CJK_REVERSE = Object.fromEntries(Object.entries(CJK_VARIANTS).map(([a,b]) => [b,a]));
  function matchChars(value) {
    return Array.from(compact(value)).map(ch => CJK_VARIANTS[ch] || CJK_REVERSE[ch] || ch);
  }

  // Finds the best approximate occurrence of a lyric inside a longer Whisper chunk.
  // The dynamic-programming start offsets let us recover the actual audio interval.
  function bestSubstringMatch(needle, haystack) {
    if (!needle.length || !haystack.length) return null;
    let previous = new Array(haystack.length + 1).fill(0);
    let previousStart = Array.from({ length: haystack.length + 1 }, (_, i) => i);
    let best = { distance: needle.length, start: 0, end: 0 };
    for (let i = 1; i <= needle.length; i++) {
      const current = new Array(haystack.length + 1);
      const currentStart = new Array(haystack.length + 1);
      current[0] = i;
      currentStart[0] = 0;
      for (let j = 1; j <= haystack.length; j++) {
        const cost = needle[i - 1] === haystack[j - 1] ? 0 : 1;
        const choices = [
          { value: previous[j] + 1, from: previousStart[j] },
          { value: current[j - 1] + 1, from: currentStart[j - 1] },
          { value: previous[j - 1] + cost, from: previousStart[j - 1] }
        ];
        let chosen = choices[0];
        for (let k = 1; k < choices.length; k++) if (choices[k].value < chosen.value) chosen = choices[k];
        current[j] = chosen.value;
        currentStart[j] = chosen.from;
      }
      previous = current;
      previousStart = currentStart;
    }
    for (let j = 1; j <= haystack.length; j++) {
      if (previous[j] < best.distance) best = { distance: previous[j], start: previousStart[j], end: j };
    }
    return { ...best, score: Math.max(0, 1 - best.distance / needle.length) };
  }

  function alignLyrics(lyrics, segments) {
    const usable = segments.filter(s => Number.isFinite(Number(s.start)) &&
      Number.isFinite(Number(s.end)) && typeof s.text === "string" && matchChars(s.text).length &&
      Number(s.end) > Number(s.start));
    const aligned = [];
    const comparison = [];
    let cursor = 0;

    for (const line of lyrics) {
      const needle = matchChars(line);
      if (needle.length < 3) {
        comparison.push({ text: line, match: null });
        continue;
      }
      let best = null;
      const searchEnd = Math.min(usable.length, cursor + 48);
      for (let i = cursor; i < searchEnd; i++) {
        let chars = [];
        let timing = [];
        const candidateEnd = Math.min(usable.length, i + 12);
        for (let j = i; j < candidateEnd; j++) {
          const segment = usable[j];
          const part = matchChars(segment.text);
          const duration = Number(segment.end) - Number(segment.start);
          for (let k = 0; k < part.length; k++) {
            chars.push(part[k]);
            timing.push({
              start: Number(segment.start) + duration * (k / part.length),
              end: Number(segment.start) + duration * ((k + 1) / part.length),
              segmentIndex: j
            });
          }
          if (!chars.length) continue;
          const found = bestSubstringMatch(needle, chars);
          if (found && (!best || found.score > best.score)) {
            const first = timing[found.start];
            const last = timing[Math.max(found.start, found.end - 1)];
            best = {
              score: found.score,
              start: first.start,
              end: last.end,
              next: last.segmentIndex + 1
            };
          }
          if (best && best.score >= 0.98) break;
        }
        if (best && best.score >= 0.98) break;
      }

      const threshold = hasCjk(line) ? 0.62 : 0.70;
      if (best && best.score >= threshold) {
        const match = {
          text: line,
          start: best.start,
          end: Math.max(best.end, best.start + 0.8),
          confidence: best.score
        };
        aligned.push(match);
        comparison.push({ text: line, match });
        cursor = Math.max(cursor, best.next);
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
    $("novita-auto-transcript").hidden = true;
    $("novita-auto-comparison").replaceChildren();
    if (!result.aligned.length) {
      syncedLines = [];
      syncedVideoId = "";
      if (overlay) overlay.textContent = "";
      $("novita-auto-preview").replaceChildren();
      setStatus("No reliable timestamps were found for these original lyric lines. No timestamps were invented. Edit the lyrics and retry without transcribing again.");
      return;
    }
    const videoId = getVideoId();
    if (videoId !== data.videoId) return setStatus("The YouTube video changed while transcription was running. Try again.");
    syncedLines = result.aligned;
    syncedVideoId = videoId;
    ensureOverlay();
    renderPreview(result.aligned);
    setStatus("Assigned timestamps to " + result.aligned.length + " of " + lyrics.length + " original lyric lines using Whisper timing (audio source: " + (data.audioSource || "unknown") + "). Only your supplied lyrics are displayed; play the video.");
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
      $("novita-auto-transcript").hidden = true;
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