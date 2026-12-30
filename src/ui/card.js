// The translation card: a view with no knowledge of where it is placed. Used by
// the in-page overlay and by the toolbar popup.
import { LANGUAGES, languageName } from '../core/languages.js';
import { loadSettings, rememberChoice, saveSettings } from '../core/settings.js';

const LINK_TEXT_LIMIT = 5_000; // longer URLs are rejected by translate.google.com

const TEMPLATE = `
  <header>
    <select class="from" aria-label="Translate from"><option value="auto">Detect language</option></select>
    <span aria-hidden="true">→</span>
    <select class="to" aria-label="Translate to"></select>
  </header>
  <div class="body" aria-live="polite">
    <p class="result" dir="auto"></p>
    <p class="reading" hidden></p>
    <div class="dictionary" hidden><p class="word"><b></b> <span></span></p><dl></dl></div>
    <p class="note" hidden></p>
    <button type="button" class="retry" hidden>Retry</button>
  </div>
  <footer>
    <button type="button" class="copy">Copy</button>
    <a target="_blank" rel="noopener noreferrer">Open in Google Translate</a>
  </footer>`;

const CLOSE_BUTTON = `
  <button type="button" class="close" aria-label="Close" title="Close (Esc)">
    <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>
  </button>`;

const element = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });

export function createCard({ onClose } = {}) {
  const card = element('section', '');
  card.className = 'card';
  card.tabIndex = -1;
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', 'Translation');
  card.innerHTML = TEMPLATE;

  const $ = (selector) => card.querySelector(selector);
  const header = $('header'), from = $('.from'), to = $('.to'), body = $('.body');
  const result = $('.result'), reading = $('.reading'), dictionary = $('.dictionary');
  const note = $('.note'), retry = $('.retry'), copy = $('.copy'), link = $('a');

  for (const select of [from, to]) {
    select.append(...LANGUAGES.map(({ code, name }) => new Option(name, code)));
  }
  if (onClose) {
    header.insertAdjacentHTML('beforeend', CLOSE_BUTTON);
    $('.close').addEventListener('click', onClose);
  }

  let text = '';
  let chosen = null; // target picked in this card; null follows the settings
  let detected = '';
  let settings;
  let latest = 0; // replies to older requests are dropped
  let copyTimer;

  async function translate() {
    const id = ++latest;
    showLoading();
    let response;
    try {
      settings = await loadSettings();
      to.value = chosen ?? settings.target;
      response = await chrome.runtime.sendMessage({
        type: 'translate',
        text,
        from: from.value,
        to: chosen ?? settings.target,
        alternate: chosen ? null : settings.alternate,
      });
    } catch {
      response = null;
    }
    if (id !== latest) return;
    if (response?.result) showResult(response.result);
    else showError(response?.error ?? 'The extension was reloaded. Refresh this page and try again.');
  }

  function showLoading() {
    body.classList.add('loading');
    body.setAttribute('aria-busy', 'true');
    result.classList.remove('error');
    result.textContent = '';
    for (const part of [reading, dictionary, note, retry]) part.hidden = true;
    copy.disabled = true;
    to.value = chosen ?? settings?.target ?? '';
    updateLink();
  }

  function finishLoading(message) {
    body.classList.remove('loading');
    body.removeAttribute('aria-busy');
    result.textContent = message;
  }

  function showError(message) {
    finishLoading(message);
    result.classList.add('error');
    retry.hidden = false;
  }

  function showResult(translation) {
    finishLoading(translation.text);
    detected = from.value === 'auto' ? translation.source : from.value;
    from.options[0].text = translation.source && from.value === 'auto'
      ? `${languageName(translation.source)} (detected)` : 'Detect language';
    to.value = translation.to;
    result.lang = translation.to;
    copy.disabled = false;

    reading.textContent = translation.reading;
    reading.hidden = !translation.reading || translation.reading === translation.text;

    dictionary.hidden = !translation.entries.length;
    if (!dictionary.hidden) {
      dictionary.querySelector('b').textContent = text;
      dictionary.querySelector('span').textContent = translation.sourceReading;
      dictionary.querySelector('dl').replaceChildren(...translation.entries.flatMap(
        ({ pos, terms }) => [element('dt', pos), element('dd', terms.join(', '))],
      ));
    }

    note.textContent = 'The text was too long, so only its beginning is translated.';
    note.hidden = !translation.truncated;
    updateLink();
  }

  function updateLink() {
    link.href = `https://translate.google.com/?${new URLSearchParams({
      sl: from.value,
      tl: to.value || 'en',
      text: text.slice(0, LINK_TEXT_LIMIT),
      op: 'translate',
    })}`;
  }

  async function copyResult() {
    const value = result.textContent;
    let copied = true;
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      // Plain http pages have no Clipboard API.
      const onCopy = (event) => {
        event.clipboardData.setData('text/plain', value);
        event.preventDefault();
        event.stopImmediatePropagation();
      };
      document.addEventListener('copy', onCopy, { once: true, capture: true });
      copied = document.execCommand('copy');
      document.removeEventListener('copy', onCopy, { capture: true });
    }
    copy.textContent = copied ? 'Copied' : 'Copy failed';
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => { copy.textContent = 'Copy'; }, 1500);
  }

  from.addEventListener('change', translate);
  to.addEventListener('change', () => {
    chosen = to.value;
    // Fails only after an extension reload, which translate() then reports.
    if (settings) saveSettings(rememberChoice(settings, chosen, detected)).catch(() => {});
    translate();
  });
  retry.addEventListener('click', translate);
  copy.addEventListener('click', copyResult);

  return {
    element: card,
    dragHandle: header,
    // Language choices made in this card carry over to the next text.
    show(next) {
      text = next;
      return translate();
    },
  };
}
