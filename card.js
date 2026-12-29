// The translation card. Injected into pages, and reused inside popup.html.
// Guarded because it is injected again on every right-click.
globalThis.showTranslationCard ??= (() => {
  const DEFAULT_LANG = 'vi';
  const LANGS = ['vi', 'en', 'zh-CN', 'zh-TW', 'ja', 'ko', 'fr', 'de', 'es', 'pt', 'it', 'ru', 'th', 'id', 'hi', 'ar'];
  const names = new Intl.DisplayNames(['en'], { type: 'language' });
  const nameOf = (code) => { try { return names.of(code); } catch { return code; } };

  const CSS = `
    :host { all: initial; }
    .card {
      box-sizing: border-box; width: 360px; max-width: calc(100vw - 16px);
      display: flex; flex-direction: column; gap: 8px; padding: 12px;
      background: #fff; color: #1f1f1f; border: 1px solid #d0d0d0; border-radius: 10px;
      box-shadow: 0 6px 24px rgba(0,0,0,.28); font: 14px/1.45 system-ui, sans-serif;
      outline: none; text-align: left;
    }
    .floating { position: fixed; z-index: 2147483647; }
    .card:not(.floating) { width: 100%; max-width: 100%; box-shadow: none; }
    header, footer { display: flex; align-items: center; gap: 6px; font-size: 12px; color: #6b6b6b; }
    select, button { font: inherit; color: inherit; background: transparent; border: 1px solid #d0d0d0; border-radius: 6px; padding: 2px 6px; cursor: pointer; }
    option { color: #1f1f1f; background: #fff; }
    .x { margin-left: auto; border: 0; font-size: 18px; line-height: 1; }
    .result { max-height: 40vh; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 16px; }
    .error { color: #c5221f; font-size: 13px; }
    a { margin-left: auto; color: #1a73e8; text-decoration: none; }
    @media (prefers-color-scheme: dark) {
      .card { background: #292a2d; color: #e8eaed; border-color: #4a4b4f; }
      header, footer { color: #9aa0a6; }
      select, button { border-color: #4a4b4f; }
      option { color: #e8eaed; background: #292a2d; }
      a { color: #8ab4f8; }
      .error { color: #f28b82; }
    }`;

  // Where the selection is, or null when the page cannot tell (PDF viewer).
  function selectionRect() {
    const selection = getSelection();
    let rect = selection.rangeCount && !selection.isCollapsed
      ? selection.getRangeAt(0).getBoundingClientRect() : null;
    if (!rect?.height && /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName)) {
      rect = document.activeElement.getBoundingClientRect();
    }
    return rect?.height ? rect : null;
  }

  function place(card, rect) {
    if (!rect) { // top right, below the PDF toolbar
      Object.assign(card.style, { top: '64px', right: '24px' });
      return;
    }
    const { offsetWidth: w, offsetHeight: h } = card;
    const clamp = (v, max) => Math.max(8, Math.min(v, max));
    const below = rect.bottom + 8;
    const top = below + h <= innerHeight - 8 ? below : rect.top - h - 8;
    Object.assign(card.style, {
      left: `${clamp(rect.left, innerWidth - w - 8)}px`,
      top: `${clamp(top, innerHeight - h - 8)}px`,
    });
  }

  let close = () => {};

  return async function show(text, container) {
    close();
    const floating = !container;
    const rect = floating ? selectionRect() : null;

    const host = document.createElement('div');
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <style>${CSS}</style>
      <div class="card" tabindex="-1">
        <header><span class="from">Detecting…</span> → <select aria-label="Translate to"></select>
          <button class="x" title="Close (Esc)">×</button></header>
        <div class="result" aria-live="polite"></div>
        <footer><button class="copy">Copy</button>
          <a target="_blank" rel="noopener">Open in Google Translate</a></footer>
      </div>`;
    const $ = (selector) => root.querySelector(selector);
    const card = $('.card'), select = $('select'), result = $('.result');
    const from = $('.from'), copy = $('.copy'), link = $('a'), x = $('.x');

    for (const code of LANGS) select.add(new Option(nameOf(code), code));

    const listeners = new AbortController();
    close = () => { listeners.abort(); host.remove(); };

    (container ?? document.documentElement).append(host);

    if (floating) {
      card.classList.add('floating');
      const on = (type, fn) => addEventListener(type, fn, { capture: true, signal: listeners.signal });
      x.onclick = () => close();
      on('keydown', (e) => { if (e.key === 'Escape') close(); });
      on('pointerdown', (e) => { if (!e.composedPath().includes(host)) close(); });
      // Clicks inside the PDF viewer or an iframe never reach this document,
      // but they do move focus away from it.
      on('blur', (e) => {
        if (e.target !== window) return;
        setTimeout(() => {
          if (!listeners.signal.aborted && document.hasFocus() && document.activeElement !== host) close();
        });
      });
    } else {
      x.remove();
    }

    let latest = 0;
    async function run() {
      const id = ++latest;
      const tl = select.value;
      result.classList.remove('error');
      result.textContent = 'Translating…';
      copy.disabled = true;
      link.href = `https://translate.google.com/?${new URLSearchParams({ sl: 'auto', tl, text, op: 'translate' })}`;
      let response;
      try {
        response = await chrome.runtime.sendMessage({ type: 'translate', text, tl });
      } catch {
        response = { error: 'The extension was reloaded. Refresh this page and try again.' };
      }
      if (id !== latest) return; // a newer language choice won
      result.textContent = response.error ?? response.text;
      result.classList.toggle('error', Boolean(response.error));
      from.textContent = response.source ? nameOf(response.source) : 'Auto';
      copy.disabled = Boolean(response.error);
      if (floating) place(card, rect);
    }

    select.onchange = () => { chrome.storage.local.set({ tl: select.value }); run(); };
    copy.onclick = async () => {
      await navigator.clipboard.writeText(result.textContent);
      copy.textContent = 'Copied';
      setTimeout(() => { copy.textContent = 'Copy'; }, 1200);
    };

    const { tl = DEFAULT_LANG } = await chrome.storage.local.get('tl');
    select.value = tl;
    if (floating) {
      place(card, rect);
      card.focus({ preventScroll: true });
    }
    await run();
  };
})();
