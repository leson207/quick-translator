const API = 'https://translate.googleapis.com/translate_a/single';

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: 'translate', title: 'Translate "%s"', contexts: ['selection'] });
});

// The browser hands us the selected text itself, so this also works in the PDF
// viewer, where page scripts cannot see the selection.
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const text = info.selectionText?.trim();
  if (!text) return;
  try {
    // Always the top frame: on a PDF tab it sits above the viewer.
    const target = { tabId: tab.id };
    await chrome.scripting.executeScript({ target, files: ['card.js'] });
    await chrome.scripting.executeScript({
      target,
      args: [text],
      func: (fromMenu) => {
        // Prefer the page's own selection when it matches: it keeps line breaks.
        const live = String(getSelection()).trim();
        const flat = (s) => s.replace(/\s+/g, ' ');
        showTranslationCard(flat(live) === flat(fromMenu) ? live : fromMenu);
      },
    });
  } catch {
    // Injection is forbidden here (chrome:// pages, Web Store, local files
    // without file access), so show the result in the toolbar popup instead.
    await chrome.storage.session.set({ pending: text });
    await chrome.action.openPopup().catch(() =>
      chrome.windows.create({ url: 'popup.html', type: 'popup', width: 400, height: 420 }));
  }
});

// Requests are made here because page scripts are subject to the page's CORS rules.
async function translate(text, tl) {
  let status;
  for (const client of ['gtx', 'at']) {
    const res = await fetch(`${API}?client=${client}&dt=t&dj=1`, {
      method: 'POST',
      body: new URLSearchParams({ sl: 'auto', tl, q: text }),
    });
    if (res.ok) {
      const data = await res.json();
      return { text: data.sentences.map((s) => s.trans ?? '').join(''), source: data.src };
    }
    status = res.status;
  }
  throw new Error(status === 429
    ? 'Google is rate-limiting requests. Try again in a minute.'
    : `Google Translate returned HTTP ${status}.`);
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg.type !== 'translate') return;
  translate(msg.text, msg.tl).then(reply, (e) => reply({ error: e.message }));
  return true; // reply asynchronously
});
