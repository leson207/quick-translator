// The small bar shown while a page is translated. A view only: it reports what
// the reader did and draws the state it is given.
import { LANGUAGES, languageName } from '../core/languages.js';
import barSheet from './bar.css' with { type: 'css' };
import { createHost } from './host.js';
import surfaceSheet from './surface.css' with { type: 'css' };

const TEMPLATE = `
  <p class="error" role="alert" hidden><span></span><button type="button" class="retry">Retry</button></p>
  <div class="row">
    <span class="state" aria-hidden="true"></span>
    <select aria-label="Translate page to"></select>
    <button type="button" class="toggle"></button>
    <button type="button" class="close" aria-label="Stop translating" title="Show original and close">
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>
    </button>
  </div>
  <span class="status" role="status"></span>`;

export function createBar({ onLanguage, onToggle, onRetry, onClose }) {
  const { host, root } = createHost('quick-translate-bar', [surfaceSheet, barSheet]);
  Object.assign(host.style, { right: '16px', bottom: '16px' });

  const bar = document.createElement('section');
  bar.className = 'bar';
  bar.setAttribute('aria-label', 'Page translation');
  bar.innerHTML = TEMPLATE;
  root.append(bar);

  const $ = (selector) => bar.querySelector(selector);
  const select = $('select'), toggle = $('.toggle'), error = $('.error'), status = $('.status');
  select.append(...LANGUAGES.map(({ code, name }) => new Option(name, code)));

  select.addEventListener('change', () => onLanguage(select.value));
  toggle.addEventListener('click', onToggle);
  $('.retry').addEventListener('click', onRetry);
  $('.close').addEventListener('click', onClose);

  // Pages that rebuild their document can throw the bar out; put it back.
  // The limit stops a tug-of-war with a page that keeps removing it.
  let returns = 20;
  function attach() {
    if (host.isConnected) return;
    document.documentElement.append(host);
    host.showPopover();
  }
  const keeper = new MutationObserver(() => {
    if (!host.isConnected && returns-- > 0) attach();
  });
  keeper.observe(document.documentElement, { childList: true, subtree: true });

  return {
    attach,
    update({ to, showing, busy, error: message }) {
      select.value = to;
      toggle.textContent = showing ? 'Show original' : 'Show translation';
      error.hidden = !message;
      error.firstElementChild.textContent = message;
      bar.classList.toggle('busy', busy);
      bar.classList.toggle('failed', Boolean(message));
      const text = busy ? 'Translating page' : `Page translation to ${languageName(to)} ${showing ? 'on' : 'hidden'}`;
      if (status.textContent !== text) status.textContent = text; // don't re-announce
    },
    remove() {
      keeper.disconnect();
      host.remove();
    },
  };
}
