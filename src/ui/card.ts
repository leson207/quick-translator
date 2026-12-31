// The translation card: a view with no knowledge of where it is placed. Used by
// the in-page overlay and by the toolbar popup.
import { LANGUAGES, languageName } from '../core/languages.js';
import { ask, type Reply } from '../core/messages.js';
import { loadSettings, rememberChoice, saveSettings, type Settings } from '../core/settings.js';
import type { CardTranslation } from '../core/types.js';
import { query } from './query.js';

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

export interface Card {
  element: HTMLElement;
  dragHandle: HTMLElement;
  // Language choices made in this card carry over to the next text.
  show(text: string): Promise<void>;
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text: string): HTMLElementTagNameMap[K] {
  const created = document.createElement(tag);
  created.textContent = text;
  return created;
}

export function createCard({ onClose }: { onClose?: () => void } = {}): Card {
  const card = element('section', '');
  card.className = 'card';
  card.tabIndex = -1;
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', 'Translation');
  card.innerHTML = TEMPLATE;

  const $ = <T extends Element = HTMLElement>(selector: string) => query<T>(card, selector);
  const header = $('header'), body = $('.body');
  const from = $<HTMLSelectElement>('.from'), to = $<HTMLSelectElement>('.to');
  const autoOption = query<HTMLOptionElement>(from, 'option');
  const result = $('.result'), reading = $('.reading'), dictionary = $('.dictionary');
  const note = $('.note'), retry = $<HTMLButtonElement>('.retry'), copy = $<HTMLButtonElement>('.copy');
  const link = $<HTMLAnchorElement>('a');

  for (const select of [from, to]) {
    select.append(...LANGUAGES.map(({ code, name }) => new Option(name, code)));
  }
  if (onClose) {
    header.insertAdjacentHTML('beforeend', CLOSE_BUTTON);
    $('.close').addEventListener('click', onClose);
  }

  let text = '';
  let chosen: string | null = null; // target picked in this card; null follows the settings
  let detected = '';
  let settings: Settings | undefined;
  let latest = 0; // replies to older requests are dropped
  let copyTimer: ReturnType<typeof setTimeout> | undefined;

  async function translate(): Promise<void> {
    const id = ++latest;
    showLoading();
    let reply: Reply<'translate'> | undefined;
    try {
      settings = await loadSettings();
      to.value = chosen ?? settings.target;
      reply = await ask('translate', {
        text,
        from: from.value,
        to: chosen ?? settings.target,
        alternate: chosen ? null : settings.alternate,
      });
    } catch {
      reply = undefined;
    }
    if (id !== latest) return;
    if (reply && 'result' in reply) showResult(reply.result);
    else showError(reply?.error ?? 'The extension was reloaded. Refresh this page and try again.');
  }

  function showLoading(): void {
    body.classList.add('loading');
    body.setAttribute('aria-busy', 'true');
    result.classList.remove('error');
    result.textContent = '';
    for (const part of [reading, dictionary, note, retry]) part.hidden = true;
    copy.disabled = true;
    to.value = chosen ?? settings?.target ?? '';
    updateLink();
  }

  function finishLoading(message: string): void {
    body.classList.remove('loading');
    body.removeAttribute('aria-busy');
    result.textContent = message;
  }

  function showError(message: string): void {
    finishLoading(message);
    result.classList.add('error');
    retry.hidden = false;
  }

  function showResult(translation: CardTranslation): void {
    finishLoading(translation.text);
    detected = from.value === 'auto' ? translation.source : from.value;
    autoOption.text = translation.source && from.value === 'auto'
      ? `${languageName(translation.source)} (detected)` : 'Detect language';
    to.value = translation.to;
    result.lang = translation.to;
    copy.disabled = false;

    reading.textContent = translation.reading;
    reading.hidden = !translation.reading || translation.reading === translation.text;

    dictionary.hidden = !translation.entries.length;
    if (!dictionary.hidden) {
      query(dictionary, 'b').textContent = text;
      query(dictionary, 'span').textContent = translation.sourceReading;
      query(dictionary, 'dl').replaceChildren(...translation.entries.flatMap(
        ({ pos, terms }) => [element('dt', pos), element('dd', terms.join(', '))],
      ));
    }

    note.textContent = 'The text was too long, so only its beginning is translated.';
    note.hidden = !translation.truncated;
    updateLink();
  }

  function updateLink(): void {
    link.href = `https://translate.google.com/?${new URLSearchParams({
      sl: from.value,
      tl: to.value || 'en',
      text: text.slice(0, LINK_TEXT_LIMIT),
      op: 'translate',
    })}`;
  }

  async function copyResult(): Promise<void> {
    const value = result.textContent ?? '';
    let copied = true;
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      // Plain http pages have no Clipboard API.
      const onCopy = (event: ClipboardEvent) => {
        event.clipboardData?.setData('text/plain', value);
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
    show(next) {
      if (next !== text) {
        detected = ''; // until the reply, a language choice must not go by the previous text
        autoOption.text = 'Detect language';
      }
      text = next;
      return translate();
    },
  };
}
