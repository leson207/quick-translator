// Puts UI on a tab: the selection card, the page translator, or, when the tab
// forbids injection, the toolbar popup.

// With no text, the popup opens for typing, showing `hint`.
export async function present(tab, text = '', hint = '') {
  const trimmed = text.trim();
  const shown = trimmed && await runOnTab(tab, 'src/ui/overlay.js', 'showOverlay', trimmed);
  if (!shown) await openPopup({ text: trimmed, hint });
}

// False when this tab cannot be translated as a whole (PDF, browser pages).
export const translatePage = (tab) => runOnTab(tab, 'src/page/index.js', 'translatePage');

export const isPageTranslated = (tab) => runOnTab(tab, 'src/page/index.js', 'isTranslationShown');

export const openPopupWithHint = (hint) => openPopup({ text: '', hint });

// Imports a module into the tab's top frame (on a PDF it sits above the viewer)
// and calls one of its functions. A result of false means "can't do it here".
async function runOnTab(tab, path, name, argument = null) {
  try {
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      args: [chrome.runtime.getURL(path), name, argument],
      func: async (url, exported, value) => {
        const module = await import(url);
        return await module[exported](value) ?? true;
      },
    });
    return injection.result === true;
  } catch {
    return false; // chrome:// pages, the Web Store, local files without access
  }
}

async function openPopup(handoff) {
  await chrome.storage.session.set({ handoff }); // read once by popup.js
  try {
    await chrome.action.openPopup();
  } catch {
    const url = chrome.runtime.getURL('src/popup/popup.html');
    await chrome.windows.create({ url, type: 'popup', width: 420, height: 520 });
  }
}
