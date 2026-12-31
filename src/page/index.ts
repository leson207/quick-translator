// "Translate this page": one session and its bar, per tab.
import { ask } from '../core/messages.js';
import { loadSettings, rememberChoice, saveSettings } from '../core/settings.js';
import type { Batch } from '../core/types.js';
import { createBar, type BarState } from '../ui/bar.js';
import { createSession, type Session } from './session.js';

// Sent to a copy left behind by an extension reload, so that it lets go.
const STOP = 'quick-translate:stop';

interface Page {
  isShown(): boolean;
  toggle(): void;
}

let current: Promise<Page> | null = null; // a promise while starting, to ignore double triggers

// Every way in (shortcut, menu, popup) does the same: translate, and on a
// translated page switch between translation and original.
export async function translatePage(): Promise<boolean> {
  if (document.contentType === 'application/pdf' || !document.body) return false;
  if (current) {
    (await current).toggle();
  } else {
    current = start().catch((error: unknown) => {
      current = null;
      throw error;
    });
    await current;
  }
  return true;
}

export async function isTranslationShown(): Promise<boolean> {
  return current ? (await current).isShown() : false;
}

async function start(): Promise<Page> {
  document.dispatchEvent(new CustomEvent(STOP));
  const settings = await loadSettings();
  const state: BarState & { detected: string } = {
    to: settings.target, detected: '', showing: true, busy: false, error: '',
  };
  const listeners = new AbortController();
  let session: Session; // opened below, once the bar it reports to exists

  const bar = createBar({
    onToggle: () => show(),
    onRetry: () => session.retry(),
    onClose: stop,
    onLanguage(picked) {
      const choice = rememberChoice(settings, picked, state.detected);
      Object.assign(settings, choice); // the next choice builds on this one
      saveSettings(choice).catch(() => {});
      session.stop();
      update({ to: picked, showing: true, busy: false, error: '' });
      session = open(picked);
    },
  });

  const update = (changes: Partial<typeof state>) => bar.update(Object.assign(state, changes));
  const open = (to: string, alternate?: string) => createSession({
    to,
    alternate,
    request,
    // A new session has yet to detect the language, but the page is still the same.
    onStatus: (status) => update({ ...status, detected: status.detected || state.detected }),
  });

  async function request(texts: string[], to: string): Promise<Batch> {
    let reply;
    try {
      reply = await ask('translate-batch', { texts, to });
    } catch {
      throw new Error('The extension was reloaded. Refresh this page to translate it.');
    }
    if (!reply || 'error' in reply) throw new Error(reply?.error ?? 'No answer from the extension.');
    return reply.result;
  }

  function show(value = !state.showing): void {
    session.setShowing(value);
    update({ showing: value });
  }

  function stop(): void {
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
