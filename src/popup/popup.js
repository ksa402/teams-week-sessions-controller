/**
 * Teams Week Sessions Controller: toolbar popup logic.
 */

const WORDS = Object.fromEntries(
  Object.entries(TWC_I18N).map(([code, words]) => [code, { ...words, title: words.popupTitle }]),
);

/** The sites the content script runs on. */
const SUPPORTED =
  /^https:\/\/([\w-]+\.)*(cloud\.microsoft|teams\.microsoft\.com|office\.com|office365\.com|outlook\.live\.com)\//;

document.addEventListener('DOMContentLoaded', async () => {
  const $ = (id) => document.getElementById(id);
  const options = {
    disableMic: $('pop-mic'),
    disableCamera: $('pop-cam'),
    disableChat: $('pop-chat'),
    disableReactions: $('pop-reactions'),
  };
  let tab = null;
  let status = { key: 'checking' }; // checking | away | reload | ready
  let count = 0;
  let running = false;

  function render() {
    const found = status.key === 'ready' && count > 0;
    $('state-text').textContent =
      status.key === 'checking'
        ? '…'
        : status.key === 'reload'
          ? UI.t('needsReload')
          : found
            ? UI.t('detectedCount').replace(/\$1|\$COUNT\$/g, count)
            : UI.t('noSessions');
    $('state').dataset.state = found ? 'on' : status.key === 'reload' ? 'warn' : 'idle';
    $('reload-notice').hidden = status.key !== 'reload';
    $('reload').hidden = status.key !== 'reload';
    $('stop').hidden = !running;
    $('start').hidden = running || status.key === 'reload';
    $('start').disabled = !found;
    Object.values(options).forEach((box) => (box.disabled = running));
  }

  const ask = (message) => chrome.tabs.sendMessage(tab.id, message).catch(() => null);
  const settings = () =>
    Object.fromEntries(Object.entries(options).map(([name, box]) => [name, box.checked]));

  Object.values(options).forEach((box) =>
    box.addEventListener('change', () => chrome.storage.local.set({ twc_settings: settings() })),
  );

  $('start').addEventListener('click', async () => {
    chrome.storage.local.set({ twc_settings: settings() });
    const response = await ask({ action: 'START_AUTOMATION', settings: settings() });
    if (response) window.close();
    else {
      status = { key: 'reload' };
      render();
    }
  });
  $('stop').addEventListener('click', async () => {
    await ask({ action: 'STOP_AUTOMATION' });
    running = false;
    render();
  });
  $('reload').addEventListener('click', async () => {
    await chrome.tabs.reload(tab.id);
    window.close();
  });

  const stored = await chrome.storage.local.get('twc_settings');
  for (const [name, box] of Object.entries(options)) {
    if (stored.twc_settings?.[name] !== undefined) box.checked = stored.twc_settings[name];
  }
  UI.start(WORDS, render);

  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!SUPPORTED.test(tab?.url || '')) {
    status = { key: 'away' };
    render();
    return;
  }
  const response = await ask({ action: 'GET_STATUS' });
  if (!response) {
    status = { key: 'reload' };
  } else {
    status = { key: 'ready' };
    count = response.sessionCount;
    running = response.isRunning;
    // follow the language Teams itself is shown in, unless the user picked one
    UI.suggest(response.teamsLanguage);
  }
  render();
});
