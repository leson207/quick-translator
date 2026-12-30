// "Translate this page": one session and its bar, per tab.
import { loadSettings, rememberChoice, saveSettings } from '../core/settings.js';
import { createBar } from '../ui/bar.js';
import { createSession } from './session.js';

// Sent to a copy left behind by an extension reload, so that it lets go.
const STOP = 'quick-translate:stop';

let current = null; // a promise while starting, to ignore double triggers

// Every way in (shortcut, menu, popup) does the same: translate, and on a
// translated page switch between translation and original.
export async function translatePage() {
  if (document.contentType === 'application/pdf' || !document.body) return false;
  if (current) {
    (await current).toggle();
  } else {
    current = start().catch((error) => {
      current = null;
      throw error;
    });
    await current;
  }
  return true;
}

export async function isTranslationShown() {
  return current ? (await current).isShown() : false;
}

async function start() {
  document.dispatchEvent(new CustomEvent(STOP));
  const settings = await loadSettings();
  const state = { to: settings.target, detected: '', showing: true, busy: false, error: '' };
  const listeners = new AbortController();
  let session;

  const bar = createBar({
    onToggle: () => show(),
    onRetry: () => session.retry(),
    onClose: stop,
    onLanguage(picked) {
      saveSettings(rememberChoice(settings, picked, state.detected)).catch(() => {});
      session.stop();
      update({ to: picked, showing: true, busy: false, error: '' });
      session = open(picked);
    },
  });

  const update = (changes) => bar.update(Object.assign(state, changes));
  const open = (to, alternate) => createSession({ to, alternate, request, onStatus: update });

  async function request(texts, to) {
    let reply;
    try {
      reply = await chrome.runtime.sendMessage({ type: 'translate-batch', texts, to });
    } catch {
      throw new Error('The extension was reloaded. Refresh this page to translate it.');
    }
    if (reply?.error) throw new Error(reply.error);
    return reply.result;
  }

  function show(value = !state.showing) {
    session.setShowing(value);
    update({ showing: value });
  }

  function stop() {
    listeners.abort();
    session.stop();
    bar.remove();
    current = null;
  }

  document.addEventListener(STOP, stop, { signal: listeners.signal });
  update({});
  session = open(settings.target, settings.alternate);
  return {
    isShown: () => state.showing,
    toggle() {
      bar.attach();
      if (state.error) session.retry();
      else show();
    },
  };
}
