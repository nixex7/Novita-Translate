(() => {
  if (window.__novitaAutoSyncInstalled) return;
  window.__novitaAutoSyncInstalled = true;

  const state = { lines: [], captions: [], observer: null, active: false, cues: [], timer: null };
  const clean = s => (s || "").replace(/\s+/g, " ").trim();
  const norm = s => clean(s).toLocaleLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\p{L}\p{N} ]/gu, "");
  const videoId = () => new URL(location.href).searchParams.get("v") || (location.pathname.startsWith("/shorts/") ? location.pathname.split("/")[2] : null);
  const player = () => document.querySelector("ytd-player, #movie_player");
  const video = () => document.querySelector("video");

  const root = document.createElement("div");
  root.id = "novita-autosync";
  root.innerHTML = `
    <button id="novita-auto-toggle" type="button" aria-expanded="false">♪ Auto-sync lyrics</button>
    <section id="novita-auto-panel" hidden>
      <header><strong>Novita · Auto-sync Lyrics</strong><button id="novita-auto-close" type="button" aria-label="Close">×</button></header>
      <p id="novita-auto-video"></p>
      <label for="novita-auto-input">Paste original lyrics / subtitles</label>
      <textarea id="novita-auto-input" rows="7" placeholder="Paste one lyric line per row…"></textarea>
      <div class="novita-auto-actions">
        <button id="novita-auto-capture" type="button">Capture visible YouTube captions</button>
        <button id="novita-auto-stop" type="button" disabled>Stop</button>
      </div>
      <button id="novita-auto-align" type="button">Align lyrics</button>
      <p id="novita-auto-status" role="status">Open the video's CC captions, then capture them while the song plays. No audio is recorded.</p>
      <div id="novita-auto-preview"></div>
    </section>`;
  document.documentElement.appendChild(root);

  const $ = id => root.querySelector("#" + id);
  const setStatus = message => { $("novita-auto-status").textContent = message; };
  const updateVideo = () => {
    const id = videoId();
    $("novita-auto-video").textContent = id ? "Detected YouTube video: " + id : "Waiting for a YouTube video…";
  };
  updateVideo();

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

  function readCaptions() {
    const nodes = document.querySelectorAll(".ytp-caption-window-container .ytp-caption-segment, .captions-text .caption-visual-line");
    return clean(Array.from(nodes).map(n => n.textContent).join(" "));
  }
  function captureTick() {
    const text = readCaptions();
    const v = video();
    if (!text || !v) return;
    const last = state.captions[state.captions.length - 1];
    if (!last || last.text !== text) state.captions.push({ text, time: v.currentTime });
  }
  $("novita-auto-capture").addEventListener("click", () => {
    if (!video()) return setStatus("The YouTube video player was not found.");
    state.captions = [];
    state.active = true;
    $("novita-auto-capture").disabled = true;
    $("novita-auto-stop").disabled = false;
    state.timer = window.setInterval(captureTick, 180);
    setStatus("Capturing only captions visibly rendered by YouTube. Let the song play with CC enabled.");
  });
  $("novita-auto-stop").addEventListener("click", () => {
    state.active = false;
    if (state.timer) clearInterval(state.timer);
    state.timer = null;
    $("novita-auto-capture").disabled = false;
    $("novita-auto-stop").disabled = true;
    setStatus("Captured " + state.captions.length + " caption changes. Now align your pasted lyrics.");
  });

  function similarity(a, b) {
    const x = norm(a), y = norm(b);
    if (!x || !y) return 0;
    if (x === y || x.includes(y) || y.includes(x)) return Math.min(x.length, y.length) / Math.max(x.length, y.length);
    const A = new Set(x.split(" ")), B = new Set(y.split(" "));
    let hit = 0; for (const w of A) if (B.has(w)) hit++;
    return (2 * hit) / (A.size + B.size);
  }
  function align() {
    const lines = $("novita-auto-input").value.split(/\r?\n/).map(clean).filter(Boolean);
    if (!lines.length) return setStatus("Paste the original lyrics first.");
    if (!state.captions.length) return setStatus("No visible YouTube captions were captured. Enable CC and capture while the video plays. Whisper audio processing is not connected yet.");
    const used = new Set();
    const cues = [];
    for (const line of lines) {
      let best = null, score = 0;
      state.captions.forEach((cap, i) => {
        if (used.has(i)) return;
        const s = similarity(line, cap.text);
        if (s > score) { score = s; best = { ...cap, index: i }; }
      });
      if (best && score >= 0.42) {
        used.add(best.index);
        cues.push({ text: line, start: best.time, score });
      }
    }
    state.cues = cues.sort((a,b) => a.start - b.start);
    if (!state.cues.length) return setStatus("Could not match the pasted lines to the captured captions. Try a closer subtitle transcription.");
    renderPreview();
    mountOverlay();
    setStatus("Matched " + state.cues.length + " of " + lines.length + " lines. Timing comes from visible YouTube captions, not Whisper.");
  }
  $("novita-auto-align").addEventListener("click", align);

  function renderPreview() {
    $("novita-auto-preview").replaceChildren();
    state.cues.forEach(c => {
      const row = document.createElement("div");
      const t = document.createElement("time");
      t.textContent = new Date(c.start * 1000).toISOString().slice(14, 19);
      const s = document.createElement("span");
      s.textContent = c.text;
      row.append(t, s);
      $("novita-auto-preview").appendChild(row);
    });
  }
  function mountOverlay() {
    let overlay = document.getElementById("novita-synced-lyric-overlay");
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.id = "novita-synced-lyric-overlay";
      (player() || document.body).appendChild(overlay);
    }
    if (state.raf) cancelAnimationFrame(state.raf);
    const tick = () => {
      const v = video();
      if (v && state.cues.length) {
        let current = null;
        for (const cue of state.cues) { if (cue.start <= v.currentTime) current = cue; else break; }
        overlay.textContent = current ? current.text : "";
      }
      state.raf = requestAnimationFrame(tick);
    };
    tick();
  }
  document.addEventListener("yt-navigate-finish", updateVideo);
  window.addEventListener("popstate", updateVideo);
})();