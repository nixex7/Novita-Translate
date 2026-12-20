chrome.runtime.onInstalled.addListener(() => {
  // Auto-sync uses a server-side audio provider and Cloudflare Workers AI.
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== "novita:autosync-transcribe") return false;
  (async () => {
    const videoId = String(message.videoId || "").trim();
    if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
      throw new Error("Invalid YouTube video ID.");
    }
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
      headers: { "content-type": "application/json", authorization: "Bearer " + token },
      body: JSON.stringify({ videoId })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error((data.error || "Transcription request failed (" + response.status + ").") + (data.detail ? " Whisper details: " + data.detail : ""));
      error.providersTried = data.providersTried;
      throw error;
    }
    sendResponse({ ok: true, data });
  })().catch(error => sendResponse({
    ok: false,
    error: error.message || "Auto-sync request failed.",
    providersTried: error.providersTried || []
  }));
  return true;
});
