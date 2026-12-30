import { createCard } from '../ui/card.js';

const TYPING_PAUSE_MS = 450;

const input = document.querySelector('textarea');
const card = createCard();
card.element.hidden = true;
input.after(card.element);

let timer;
let shown = '';

function translate() {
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

const pageButton = document.querySelector('.page');
const pageError = document.querySelector('.page-error');
chrome.runtime.sendMessage({ type: 'page-state' }).then((reply) => {
  if (reply?.shown) pageButton.textContent = 'Show original';
});
pageButton.addEventListener('click', async () => {
  const reply = await chrome.runtime.sendMessage({ type: 'translate-page' });
  if (reply?.ok) {
    window.close();
    return;
  }
  pageError.textContent = 'This page can’t be translated as a whole. Select text and press Alt+T, or paste it above.';
  pageError.hidden = false;
});

// Handed over by the background when there is no card on the page.
const { handoff } = await chrome.storage.session.get('handoff');
if (handoff) {
  await chrome.storage.session.remove('handoff');
  if (handoff.hint) input.placeholder = handoff.hint;
  input.value = handoff.text;
  translate();
}
