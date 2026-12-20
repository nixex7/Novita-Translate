(() => {
  if (window.__novitaAutoSyncInstalled) return;
  window.__novitaAutoSyncInstalled = true;

  const clean = value => (value || "").replace(/\s+/g, " ").trim();
  const getVideoId = () => {
    const url = new URL(location.href);
    return url.searchParams.get("v") ||
      (url.pathname.startsWith("/shorts/") ? url.pathname.split("/")[2] : null);
  };

  const root = document.createElement("div");
  root.id = "novita-autosync";
  root.innerHTML = "<button id='novita-auto-toggle' type='button' aria-expanded='false'>♪ YouTube AI Transcription</button>" +
    "<section id='novita-auto-panel' hidden>" +
    "<header><strong>Novita · YouTube AI Transcription</strong><div class='novita-auto-header-actions'><button id='novita-auto-hide-controls' type='button' aria-expanded='true'>Hide buttons</button><button id='novita-auto-close' type='button' aria-label='Close'>×</button></div></header>" +
    "<div id='novita-auto-controls'>" +
    "<p id='novita-auto-video'></p>" +
    "<button id='novita-auto-transcribe' type='button'>Transcribe and translate with Whisper</button>" +
    "<button id='novita-auto-retry' type='button' disabled>Translate Whisper segments again</button>" +
    "</div>" +
    "<p id='novita-auto-status' role='status'>Whisper segments will be translated into English using the engine selected in Novita settings. Samplecut is tried first; Firecrawl is the fallback.</p>" +
    "<div id='novita-auto-preview'></div><details id='novita-auto-transcript' hidden><summary>Show full Whisper transcript</summary><pre id='novita-auto-transcript-text'></pre></details></section>";
  document.documentElement.appendChild(root);

  const $ = id => root.querySelector("#" + id);
  let syncedLines = [];
  let syncedVideoId = "";
  let overlay = null;
  let currentVideo = null;
  let lastTranscription = null;
  let translationRun = 0;

  const setStatus = message => { $("novita-auto-status").textContent = message; };
  const updateVideo = () => {
    const id = getVideoId();
    $("novita-auto-video").textContent = id ? "Detected YouTube video: " + id : "Waiting for a YouTube video…";
    if (id !== syncedVideoId) clearSync();
  };
  const clearSync = () => {
    translationRun++;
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
    for (const line of lines.slice(0, 30)) {
      const item = document.createElement("div");
      const time = document.createElement("time");
      time.textContent = line.start.toFixed(1) + "s";
      const textWrap = document.createElement("span");
      textWrap.className = "novita-line-text";
      const translated = document.createElement("strong");
      translated.textContent = line.translatedText || line.originalText;
      const original = document.createElement("small");
      original.textContent = line.originalText;
      textWrap.append(translated, original);
      item.append(time, textWrap);
      preview.appendChild(item);
    }
  }

  function renderTranscript(data) {
    const transcript = $("novita-auto-transcript-text");
    transcript.textContent = typeof data.transcript === "string" && data.transcript.trim()
      ? data.transcript : "Whisper did not return a readable transcript.";
    $("novita-auto-transcript").hidden = false;
  }

  async function translateSegment(text, engine, sourceLanguage) {
    const source = sourceLanguage && sourceLanguage !== "auto" ? sourceLanguage : "auto";
    let url;
    if (engine === "google") {
      url = new URL("https://translate.googleapis.com/translate_a/single");
      url.search = new URLSearchParams({ client: "gtx", sl: source, tl: "en", dt: "t", q: text }).toString();
    } else if (engine === "mozhi") {
      url = new URL("https://mozhi.aryak.me/api/translate");
      url.search = new URLSearchParams({ engine: "google", from: source, to: "en", text }).toString();
    } else {
      let myMemorySource = source;
      if (myMemorySource === "auto") {
        const detectUrl = new URL("https://translate.googleapis.com/translate_a/single");
        detectUrl.search = new URLSearchParams({ client: "gtx", sl: "auto", tl: "en", dt: "t", q: text }).toString();
        const detectResponse = await fetch(detectUrl.toString(), { method: "GET", credentials: "omit" });
        if (!detectResponse.ok) throw new Error("Could not detect the source language for MyMemory.");
        const detected = await detectResponse.json();
        myMemorySource = typeof detected?.[2] === "string" ? detected[2] : "";
        if (!myMemorySource || myMemorySource === "auto") {
          throw new Error("Could not detect the source language for MyMemory. Select it in Novita settings.");
        }
      }
      url = new URL("https://api.mymemory.translated.net/get");
      url.search = new URLSearchParams({ q: text, langpair: myMemorySource + "|en" }).toString();
    }

    const response = await fetch(url.toString(), { method: "GET", credentials: "omit" });
    if (!response.ok) throw new Error(engine + " returned HTTP " + response.status);
    const data = await response.json();
    let translated = "";
    if (engine === "google") {
      translated = Array.isArray(data?.[0]) ? data[0].map(part => part?.[0] || "").join("") : "";
    } else if (engine === "mozhi") {
      translated = data?.["translated-text"] || data?.translatedText || data?.translation || "";
    } else {
      translated = data?.responseData?.translatedText || "";
      if (data?.responseStatus && Number(data.responseStatus) >= 400) {
        throw new Error(data.responseDetails || "MyMemory could not translate this segment.");
      }
    }
    translated = clean(translated);
    if (!translated) throw new Error("The translation service returned an empty result.");
    return translated;
  }

  async function translateWhisperLines(lines, runId) {
    const settings = await chrome.storage.sync.get({ engine: "mymemory", sourceLanguage: "auto" });
    const allowed = ["mymemory", "google", "mozhi"];
    const engine = allowed.includes(settings.engine) ? settings.engine : "mymemory";
    let failed = 0;
    let cursor = 0;

    async function worker() {
      while (cursor < lines.length) {
        const index = cursor++;
        if (runId !== translationRun) return;
        try {
          lines[index].translatedText = await translateSegment(
            lines[index].originalText, engine, settings.sourceLanguage || "auto"
          );
        } catch (error) {
          failed++;
          lines[index].translatedText = lines[index].originalText;
          lines[index].translationError = error.message || "Translation failed";
        }
      }
    }

    await Promise.all(Array.from({ length: Math.min(3, lines.length) }, () => worker()));
    return { engine, failed };
  }

  async function displayWhisperLyrics() {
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
        originalText: clean(segment.text),
        translatedText: "",
        start: Number(segment.start),
        end: Number(segment.end),
        timingMethod: "whisper-native"
      }));
    if (!lines.length) {
      syncedLines = [];
      syncedVideoId = "";
      if (overlay) overlay.textContent = "";
      $("novita-auto-preview").replaceChildren();
      setStatus("Whisper returned no timestamped segments. There is nothing to translate or synchronize.");
      return;
    }

    const runId = ++translationRun;
    syncedLines = lines;
    syncedVideoId = videoId;
    $("novita-auto-retry").disabled = true;
    setStatus("Translating " + lines.length + " Whisper segments into English…");
    const result = await translateWhisperLines(lines, runId);
    if (runId !== translationRun || videoId !== getVideoId()) return;
    ensureOverlay();
    renderPreview(lines);
    $("novita-auto-retry").disabled = false;
    const source = data.audioSource || "unknown";
    setStatus("Translated Whisper's " + lines.length + " timestamped segments with " + result.engine +
      ". " + result.failed + " segment(s) could not be translated and remain in the original language. Audio source: " + source + ".");
    if (currentVideo) currentVideo.dispatchEvent(new Event("timeupdate"));
  }

  async function transcribe() {
    const videoId = getVideoId();
    if (!videoId) return setStatus("No YouTube video is detected.");
    const button = $("novita-auto-transcribe");
    button.disabled = true;
    $("novita-auto-retry").disabled = true;
    setStatus("Trying Samplecut first, then Firecrawl if needed. Sending authorized audio to Cloudflare Whisper…");
    try {
      const result = await chrome.runtime.sendMessage({
        type: "novita:autosync-transcribe",
        videoId
      });
      if (!result?.ok) {
        const failure = new Error(result?.error || "YouTube AI transcription request failed.");
        failure.providersTried = result?.providersTried;
        throw failure;
      }
      lastTranscription = result.data;
      $("novita-auto-transcript").hidden = true;
      renderTranscript(result.data);
      await displayWhisperLyrics();
    } catch (error) {
      setStatus((error.message || "YouTube AI transcription could not start.") +
        (Array.isArray(error.providersTried) && error.providersTried.length ? " Details: " + error.providersTried.join(" · ") : ""));
    } finally {
      button.disabled = false;
    }
  }

  function updateOverlay() {
    if (!syncedLines.length || syncedVideoId !== getVideoId()) return;
    ensureOverlay();
    if (!currentVideo || !overlay) return;
    const time = currentVideo.currentTime;
    let active = null;
    for (let i = 0; i < syncedLines.length; i++) {
      const line = syncedLines[i];
      const next = syncedLines[i + 1];
      const end = next ? Math.max(line.end, next.start) : line.end;
      if (time >= line.start && time < end) { active = line; break; }
    }
    overlay.textContent = active ? (active.translatedText || active.originalText) : "";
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
  $("novita-auto-hide-controls").addEventListener("click", () => {
    const controls = $("novita-auto-controls");
    const hidden = !controls.hidden;
    controls.hidden = hidden;
    $("novita-auto-hide-controls").textContent = hidden ? "Show buttons" : "Hide buttons";
    $("novita-auto-hide-controls").setAttribute("aria-expanded", String(!hidden));
  });
  document.addEventListener("yt-navigate-finish", updateVideo);
  window.addEventListener("popstate", updateVideo);
  document.addEventListener("timeupdate", updateOverlay, true);
  document.addEventListener("seeking", updateOverlay, true);
  updateVideo();
})();