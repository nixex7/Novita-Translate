(() => {
  if (window.__novitaAutoSyncInstalled) return;
  window.__novitaAutoSyncInstalled = true;

  const clean = value => (value || "").replace(/\\s+/g, " ").trim();
  const getVideoId = () => {
    const url = new URL(location.href);
    return url.searchParams.get("v") ||
      (url.pathname.startsWith("/shorts/") ? url.pathname.split("/")[2] : null);
  };

  const root = document.createElement("div");
  root.id = "novita-autosync";
  root.innerHTML = `
    <button id="novita-auto-toggle" type="button" aria-expanded="false">♪ Auto-sync lyrics</button>
    <section id="novita-auto-panel" hidden>
      <header><strong>Novita · Auto-sync Lyrics</strong><button id="novita-auto-close" type="button" aria-label="Close">×</button></header>
      <p id="novita-auto-video"></p>
      <label for="novita-auto-input">Paste original lyrics</label>
      <textarea id="novita-auto-input" rows="7" placeholder="Paste one lyric line per row…"></textarea>
      <button id="novita-auto-transcribe" type="button">Transcribe with Cloudflare Whisper</button>
      <p id="novita-auto-status" role="status">No YouTube subtitles or CC are needed. Whisper needs an authorized audio source; the server-side audio-source connector is not configured yet.</p>
    </section>`;
  document.documentElement.appendChild(root);

  const $ = id => root.querySelector("#" + id);
  const updateVideo = () => {
    const id = getVideoId();
    $("novita-auto-video").textContent = id
      ? "Detected YouTube video: " + id
      : "Waiting for a YouTube video…";
  };
  const setStatus = message => { $("novita-auto-status").textContent = message; };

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
  $("novita-auto-transcribe").addEventListener("click", async () => {
    const videoId = getVideoId();
    const lyrics = $("novita-auto-input").value.split(/\\r?\\n/).map(clean).filter(Boolean);
    if (!videoId) return setStatus("No YouTube video is detected.");
    if (!lyrics.length) return setStatus("Paste the original lyrics first.");
    setStatus("Video detected and lyrics received. Cloudflare Whisper is the selected transcription engine, but no authorized audio-source connector is configured on the Worker yet. No CC or browser audio capture will be used.");
  });

  updateVideo();
  document.addEventListener("yt-navigate-finish", updateVideo);
  window.addEventListener("popstate", updateVideo);
})();
