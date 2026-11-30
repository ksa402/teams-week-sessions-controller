/**
 * Teams Week Controller: toolbar popup logic.
 */

document.addEventListener('DOMContentLoaded', async () => {
  let currentLang = 'ar';
  let currentDict = {};

  function applyLanguage(lang) {
    if (!lang) lang = 'ar';
    currentLang = lang;
    currentDict =
      (typeof TWC_I18N !== 'undefined' && TWC_I18N[lang]) ||
      (typeof TWC_I18N !== 'undefined' && TWC_I18N['ar']) ||
      {};

    const isRtl = ['ar', 'ur', 'fa', 'he'].includes(lang.split('-')[0].toLowerCase());
    document.documentElement.dir = isRtl ? 'rtl' : 'ltr';
    document.documentElement.lang = lang;

    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.getAttribute('data-i18n');
      let msg = currentDict[key];
      if (!msg && chrome.i18n?.getMessage) {
        msg = chrome.i18n.getMessage(key);
      }
      if (msg) el.textContent = msg;
    });

    return currentDict;
  }

  // Initial fallback from browser UI or default
  const browserLang = (chrome.i18n?.getUILanguage?.() || 'ar').toLowerCase().split('-')[0];
  applyLanguage(browserLang);

  const countBadge = document.getElementById('detected-count');
  const reloadBanner = document.getElementById('reload-banner');
  const doReloadBtn = document.getElementById('btn-do-reload');
  const micCheck = document.getElementById('pop-mic');
  const camCheck = document.getElementById('pop-cam');
  const chatCheck = document.getElementById('pop-chat');
  const reactionsCheck = document.getElementById('pop-reactions');
  const startBtn = document.getElementById('pop-start-btn');
  const stopBtn = document.getElementById('pop-stop-btn');

  // Query active tab
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

  if (!tab || !tab.id) {
    countBadge.textContent = currentDict['inactive'] || chrome.i18n?.getMessage('inactive') || 'Inactive';
    startBtn.disabled = true;
    return;
  }

  // Reload tab button
  doReloadBtn?.addEventListener('click', () => {
    chrome.tabs.reload(tab.id, () => {
      window.close();
    });
  });

  // Load saved settings if any
  chrome.storage?.local?.get(['twc_settings'], (result) => {
    if (result.twc_settings) {
      const s = result.twc_settings;
      if (s.disableMic !== undefined) micCheck.checked = s.disableMic;
      if (s.disableCamera !== undefined) camCheck.checked = s.disableCamera;
      if (s.disableChat !== undefined) chatCheck.checked = s.disableChat;
      if (s.disableReactions !== undefined) reactionsCheck.checked = s.disableReactions;
    }
  });

  // Check connection to content script
  function queryStatus() {
    try {
      chrome.tabs.sendMessage(tab.id, { action: 'GET_STATUS' }, (response) => {
        if (chrome.runtime.lastError || !response) {
          // Probe Teams page directly for language if content script isn't answering yet
          try {
            chrome.scripting?.executeScript(
              {
                target: { tabId: tab.id },
                func: () => {
                  const l = (
                    document.documentElement.getAttribute('lang') ||
                    document.body?.getAttribute('lang') ||
                    ''
                  ).toLowerCase();
                  const d = (
                    document.documentElement.getAttribute('dir') ||
                    document.body?.getAttribute('dir') ||
                    ''
                  ).toLowerCase();
                  if (l.startsWith('ar')) return 'ar';
                  if (l.startsWith('en')) return 'en';
                  if (l.startsWith('fr')) return 'fr';
                  if (l.startsWith('es')) return 'es';
                  if (l.startsWith('de')) return 'de';
                  if (l.startsWith('tr')) return 'tr';
                  if (d === 'rtl') return 'ar';
                  return d === 'ltr' ? 'en' : 'ar';
                },
              },
              (results) => {
                if (results && results[0] && results[0].result) {
                  applyLanguage(results[0].result);
                }
              },
            );
          } catch (e) {}

          countBadge.textContent =
            currentDict['needsReload'] || chrome.i18n?.getMessage('needsReload') || 'Reload Required';
          countBadge.style.background = '#d88100';
          if (reloadBanner) reloadBanner.style.display = 'block';
          return;
        }

        if (reloadBanner) reloadBanner.style.display = 'none';

        // Match Teams in-page language
        if (response.teamsLanguage) {
          applyLanguage(response.teamsLanguage);
        }

        if (response.sessionCount > 0) {
          const tmpl =
            currentDict['detectedCount'] ||
            chrome.i18n?.getMessage('detectedCount') ||
            '$COUNT$ sessions detected';
          countBadge.textContent = tmpl.replace(/\$1|\$COUNT\$/g, response.sessionCount);
          countBadge.style.background = '#107c10';
        } else {
          countBadge.textContent =
            currentDict['noSessions'] || chrome.i18n?.getMessage('noSessions') || 'Open Calendar (Week view)';
          countBadge.style.background = '#5b5fc7';
        }

        if (response.isRunning) {
          startBtn.style.display = 'none';
          stopBtn.style.display = 'flex';
        }
      });
    } catch (err) {
      if (reloadBanner) reloadBanner.style.display = 'block';
    }
  }

  queryStatus();

  function getSettings() {
    const settings = {
      disableMic: micCheck.checked,
      disableCamera: camCheck.checked,
      disableChat: chatCheck.checked,
      disableReactions: reactionsCheck.checked,
    };
    chrome.storage?.local?.set({ twc_settings: settings });
    return settings;
  }

  // Start Automation
  startBtn.addEventListener('click', () => {
    const settings = getSettings();
    chrome.tabs.sendMessage(tab.id, { action: 'START_AUTOMATION', settings }, (response) => {
      if (chrome.runtime.lastError) {
        if (reloadBanner) reloadBanner.style.display = 'block';
        return;
      }
      startBtn.style.display = 'none';
      stopBtn.style.display = 'flex';
      window.close();
    });
  });

  // Stop Automation
  stopBtn.addEventListener('click', () => {
    chrome.tabs.sendMessage(tab.id, { action: 'STOP_AUTOMATION' }, () => {
      startBtn.style.display = 'flex';
      stopBtn.style.display = 'none';
    });
  });

  // Support / Buy Me a Coffee
  const coffeeBtn = document.getElementById('btn-coffee');
  if (coffeeBtn) {
    coffeeBtn.addEventListener('click', (e) => {
      e.preventDefault();
      if (typeof chrome !== 'undefined' && chrome.tabs?.create) {
        chrome.tabs.create({ url: 'https://buymeacoffee.com/ksa402' });
      } else {
        window.open('https://buymeacoffee.com/ksa402', '_blank');
      }
    });
  }
});
