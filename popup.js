const input = document.querySelector('textarea');
const output = document.querySelector('#out');

const translateInput = () => {
  const text = input.value.trim();
  if (text) showTranslationCard(text, output);
};

input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    translateInput();
  }
});

// Text handed over by the context menu on pages where the card cannot be injected.
chrome.storage.session.get('pending').then(({ pending }) => {
  if (!pending) return;
  chrome.storage.session.remove('pending');
  input.value = pending;
  translateInput();
});
