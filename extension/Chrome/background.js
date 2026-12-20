chrome.runtime.onInstalled.addListener(() => {
  // Auto-sync uses Cloudflare Workers AI Whisper once an authorized server-side
  // audio-source connector is configured. No YouTube CC scraping, microphone,
  // tab capture, or undocumented media extraction is used.
});
