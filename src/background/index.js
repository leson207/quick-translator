// Wiring only: browser events in, translator and presenter out.
import { googleTranslate, googleTranslateBatch } from '../core/google.js';
import { createTranslator } from '../core/translator.js';
import { isPageTranslated, openPopupWithHint, present, translatePage } from './present.js';
import { readSelection } from './selection.js';

const UNREADABLE = 'The selection can’t be read here. Right-click it and press T, or paste it.';
const NO_PAGE = 'This page can’t be translated as a whole. Select text and press Alt+T, or paste it.';

const translator = createTranslator(googleTranslate);
const activeTab = async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0];

chrome.runtime.onInstalled.addListener(() => {
  // Start clean: after an update the old entry, with its old title, is still there.
  // "&T" makes T the menu's access key (Windows and Linux). The two entries never
  // show together, so Chrome keeps both at the top level instead of in a submenu.
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'translate', title: '&Translate “%s”', contexts: ['selection'] });
    chrome.contextMenus.create({ id: 'translate-page', title: '&Translate page / show original', contexts: ['page'] });
  });
});

async function page(tab) {
  if (!await translatePage(tab)) await openPopupWithHint(NO_PAGE);
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'translate-page') page(tab);
  else present(tab, info.selectionText);
});

chrome.commands.onCommand.addListener(async (command, tab) => {
  tab ??= await activeTab();
  if (command === 'translate-page') {
    await page(tab);
  } else if (command === 'translate-selection') {
    const selected = await readSelection(tab);
    await present(tab, selected ?? '', selected === null ? UNREADABLE : '');
  }
});

// The UI asks here because page scripts are bound by the page's CORS rules.
const handlers = {
  translate: async (message) => ({ result: await translator.translate(message.text, message) }),
  'translate-batch': async ({ texts, to }) => ({ result: await googleTranslateBatch({ texts, from: 'auto', to }) }),
  'translate-page': async () => ({ ok: await translatePage(await activeTab()) }),
  'page-state': async () => ({ shown: await isPageTranslated(await activeTab()) }),
};

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  const handler = handlers[message?.type];
  if (!handler) return false;
  handler(message).then(reply, (error) => reply({ error: error.message }));
  return true; // reply asynchronously
});
