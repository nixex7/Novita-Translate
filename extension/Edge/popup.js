const enabledInput = document.getElementById('enabled');
const engineInput = document.getElementById('engine');
const sourceInput = document.getElementById('sourceLanguage');
const geminiKeyInput = document.getElementById('geminiLyricsApiKey');
const status = document.getElementById('status');

async function loadSettings() {
  const settings = await chrome.storage.sync.get({
    enabled: true,
    engine: 'mymemory',
    sourceLanguage: 'auto',
  });
  enabledInput.checked = settings.enabled !== false;
  const supportedEngines = ['mymemory', 'google', 'mozhi'];
  const selectedEngine = supportedEngines.includes(settings.engine) ? settings.engine : 'mymemory';
  engineInput.value = selectedEngine;
  if (settings.engine !== selectedEngine) await chrome.storage.sync.set({ engine: selectedEngine });
  sourceInput.value = settings.sourceLanguage;
  const localSettings = await chrome.storage.local.get({ geminiLyricsApiKey: '' });
  geminiKeyInput.value = localSettings.geminiLyricsApiKey || '';
  status.textContent = settings.enabled === false
    ? 'Translator overlay disabled.'
    : 'Choose an engine, open a YouTube video and turn on CC.';
}

async function saveSettings() {
  await chrome.storage.sync.set({
    enabled: enabledInput.checked,
    engine: engineInput.value,
    sourceLanguage: sourceInput.value
  });
  await chrome.storage.local.set({ geminiLyricsApiKey: geminiKeyInput.value.trim() });
  status.textContent = 'Settings saved. Refresh YouTube if the control is already open.';
}

[enabledInput, engineInput, sourceInput, geminiKeyInput].forEach(input => {
  input.addEventListener('change', saveSettings);
});
loadSettings();

