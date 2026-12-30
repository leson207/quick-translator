// Puts UI on a tab: the selection card, the page translator, or, when the tab
// forbids injection, the toolbar popup.
import type { Handoff } from '../core/messages.js';

// Modules that can be run on a tab, by their path under dist/.
interface Modules {
  'ui/overlay': typeof import('../ui/overlay.js');
  'page/index': typeof import('../page/index.js');
}

type Tab = chrome.tabs.Tab | undefined;

// With no text, the popup opens for typing, showing `hint`.
export async function present(tab: Tab, text = '', hint = ''): Promise<void> {
  const trimmed = text.trim();
  const shown = trimmed !== '' && await runOnTab(tab, 'ui/overlay', 'showOverlay', trimmed);
  if (!shown) await openPopup({ text: trimmed, hint });
}

// False when this tab cannot be translated as a whole (PDF, browser pages).
export const translatePage = (tab: Tab) => runOnTab(tab, 'page/index', 'translatePage');

export const isPageTranslated = (tab: Tab) => runOnTab(tab, 'page/index', 'isTranslationShown');

export const openPopupWithHint = (hint: string) => openPopup({ text: '', hint });

// Imports a module into the tab's top frame (on a PDF it sits above the viewer)
// and calls one of its functions. A result of false means "can't do it here".
async function runOnTab<Path extends keyof Modules>(
  tab: Tab,
  path: Path,
  name: keyof Modules[Path] & string,
  argument: string | null = null,
): Promise<boolean> {
  if (tab?.id === undefined) return false;
  try {
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      args: [chrome.runtime.getURL(`dist/${path}.js`), name, argument],
      // Runs in the page: compiled output must not add helpers from this file.
      func: async (url: string, exported: string, value: string | null) => {
        const module = await import(url) as Record<string, (value: string | null) => unknown>;
        return await module[exported]?.(value) ?? true;
      },
    });
    return injection?.result === true;
  } catch {
    return false; // chrome:// pages, the Web Store, local files without access
  }
}

async function openPopup(handoff: Handoff): Promise<void> {
  await chrome.storage.session.set({ handoff }); // read once by popup.ts
  try {
    await chrome.action.openPopup();
  } catch {
    const url = chrome.runtime.getURL('static/popup.html');
    await chrome.windows.create({ url, type: 'popup', width: 420, height: 520 });
  }
}
