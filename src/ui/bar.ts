// The small bar shown while a page is translated. A view only: it reports what
// the reader did and draws the state it is given.
import barSheet from '../../static/bar.css' with { type: 'css' };
import surfaceSheet from '../../static/surface.css' with { type: 'css' };
import { LANGUAGES, languageName } from '../core/languages.js';
import { createHost } from './host.js';
import { query } from './query.js';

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

export interface BarState {
  to: string;
  showing: boolean; // translation on screen, as opposed to the original
  busy: boolean;
  error: string;
}

export interface BarActions {
  onLanguage(code: string): void;
  onToggle(): void;
  onRetry(): void;
  onClose(): void;
}

export interface Bar {
  attach(): void;
  update(state: BarState): void;
  remove(): void;
}

export function createBar({ onLanguage, onToggle, onRetry, onClose }: BarActions): Bar {
  const { host, root } = createHost('quick-translate-bar', [surfaceSheet, barSheet]);
  Object.assign(host.style, { right: '16px', bottom: '16px' });

  const bar = document.createElement('section');
  bar.className = 'bar';
  bar.setAttribute('aria-label', 'Page translation');
  bar.innerHTML = TEMPLATE;
  root.append(bar);

  const $ = <T extends Element = HTMLElement>(selector: string) => query<T>(bar, selector);
  const select = $<HTMLSelectElement>('select'), toggle = $('.toggle'), status = $('.status');
  const error = $('.error'), message = query(error, 'span');
  select.append(...LANGUAGES.map(({ code, name }) => new Option(name, code)));

  select.addEventListener('change', () => onLanguage(select.value));
  toggle.addEventListener('click', onToggle);
  $('.retry').addEventListener('click', onRetry);
  $('.close').addEventListener('click', onClose);

  // Pages that rebuild their document can throw the bar out; put it back.
  // The limit stops a tug-of-war with a page that keeps removing it.
  let returns = 20;
  function attach(): void {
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
    update({ to, showing, busy, error: failure }) {
      select.value = to;
      toggle.textContent = showing ? 'Show original' : 'Show translation';
      error.hidden = !failure;
      message.textContent = failure;
      bar.classList.toggle('busy', busy);
      bar.classList.toggle('failed', Boolean(failure));
      const text = busy ? 'Translating page' : `Page translation to ${languageName(to)} ${showing ? 'on' : 'hidden'}`;
      if (status.textContent !== text) status.textContent = text; // don't re-announce
    },
    remove() {
      keeper.disconnect();
      host.remove();
    },
  };
}
