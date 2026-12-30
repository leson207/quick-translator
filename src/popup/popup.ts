// The toolbar popup: a box to type into, the card, and the page button.
import { ask, type Handoff } from '../core/messages.js';
import { createCard } from '../ui/card.js';
import { query } from '../ui/query.js';

const TYPING_PAUSE_MS = 450;
const NO_PAGE = 'This page can’t be translated as a whole. Select text and press Alt+T, or paste it above.';

const input = query<HTMLTextAreaElement>(document, 'textarea');
const card = createCard();
card.element.hidden = true;
input.after(card.element);

let timer: ReturnType<typeof setTimeout> | undefined;
let shown = '';

function translate(): void {
  clearTimeout(timer);
  const text = input.value.trim();
  card.element.hidden = !text;
  if (text && text !== shown) card.show(text);
  shown = text;
}

input.addEventListener('input', () => {
  clearTimeout(timer);
  timer = setTimeout(translate, TYPING_PAUSE_MS);
});

input.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
  event.preventDefault();
  translate();
});

const pageButton = query<HTMLButtonElement>(document, '.page');
const pageError = query(document, '.page-error');

ask('page-state', {}).then((reply) => {
  if (reply && 'shown' in reply && reply.shown) pageButton.textContent = 'Show original';
});

pageButton.addEventListener('click', async () => {
  const reply = await ask('translate-page', {});
  if (reply && 'ok' in reply && reply.ok) {
    window.close();
    return;
  }
  pageError.textContent = NO_PAGE;
  pageError.hidden = false;
});

// Handed over by the background when there is no card on the page.
const { handoff } = await chrome.storage.session.get<{ handoff?: Handoff }>('handoff');
if (handoff) {
  await chrome.storage.session.remove('handoff');
  if (handoff.hint) input.placeholder = handoff.hint;
  input.value = handoff.text;
  translate();
}
