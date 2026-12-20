chrome.runtime.onInstalled.addListener(() => {
  // Auto-sync currently uses captions rendered visibly by the YouTube player.
  // No audio capture, tab capture, microphone, or undocumented media extraction is used.
});
