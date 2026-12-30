// Floats a card over the page: placement, dragging and dismissal.
import cardSheet from '../../static/card.css' with { type: 'css' };
import surfaceSheet from '../../static/surface.css' with { type: 'css' };
import { createCard } from './card.js';
import { createHost } from './host.js';
import { clampToViewport, placeCard, type Point } from './position.js';

let close = () => {};

export function showOverlay(fromBrowser: string): void {
  // Read everything about the selection before the previous card goes away.
  const text = keepLineBreaks(fromBrowser);
  const anchor = selectionRect();
  // While a modal dialog is open, anything outside it is visible but not clickable.
  const parent = [...document.querySelectorAll('dialog:modal')].at(-1) ?? document.documentElement;
  close();
  const previousFocus = document.activeElement as HTMLElement | null;

  const { host, root } = createHost('quick-translate-card', [surfaceSheet, cardSheet], parent);
  const listeners = new AbortController();
  const { signal } = listeners;
  const card = createCard({ onClose: () => close() });
  root.append(card.element);

  let dragged: Point | null = null; // once moved by hand, the card stays where it was put
  const place = () => {
    const size = { width: host.offsetWidth, height: host.offsetHeight };
    const viewport = { width: document.documentElement.clientWidth || innerWidth, height: innerHeight };
    const { x, y } = dragged
      ? clampToViewport(dragged, size, viewport)
      : placeCard(anchor, size, viewport);
    host.style.left = `${x}px`;
    host.style.top = `${y}px`;
  };
  const resizes = new ResizeObserver(place); // the card grows when the reply arrives
  resizes.observe(card.element);
  place();

  close = () => {
    close = () => {};
    const hadFocus = document.activeElement === host;
    listeners.abort();
    resizes.disconnect();
    host.remove();
    if (hadFocus) previousFocus?.focus?.({ preventScroll: true });
  };

  const onWindow = <K extends keyof WindowEventMap>(type: K, handler: (event: WindowEventMap[K]) => void) =>
    addEventListener(type, handler, { capture: true, signal });
  onWindow('resize', place);
  onWindow('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation(); // only the card closes, not the page's own dialog
    close();
  });
  onWindow('pointerdown', (event) => {
    if (!event.composedPath().includes(host)) close();
  });
  // Clicks inside the PDF viewer or an iframe never reach this document, but
  // they do move focus away from it.
  onWindow('blur', (event) => {
    if (event.target !== window) return;
    setTimeout(() => {
      if (!signal.aborted && document.hasFocus() && document.activeElement !== host) close();
    });
  });

  const handle = card.dragHandle;
  handle.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || (event.target as Element).closest('select, button')) return;
    event.preventDefault();
    const box = host.getBoundingClientRect();
    const grab = { x: event.clientX - box.left, y: event.clientY - box.top };
    const move = ({ clientX, clientY }: PointerEvent) => {
      dragged = { x: clientX - grab.x, y: clientY - grab.y };
      place();
    };
    handle.setPointerCapture(event.pointerId);
    handle.addEventListener('pointermove', move, { signal });
    handle.addEventListener('lostpointercapture', () => handle.removeEventListener('pointermove', move), { once: true });
  });

  card.element.focus({ preventScroll: true });
  card.show(text); // not awaited: the card is already on screen
}

// The browser's copy of the selection is flattened; the page's keeps its lines.
function keepLineBreaks(fromBrowser: string): string {
  const live = String(getSelection()).trim();
  const flat = (value: string) => value.replace(/\s+/g, ' ');
  return flat(live) === flat(fromBrowser) ? live : fromBrowser;
}

// Where the selection is, or null when the page cannot tell (PDF viewer).
function selectionRect(): DOMRect | null {
  const selection = getSelection();
  let rect = selection?.rangeCount && !selection.isCollapsed
    ? selection.getRangeAt(0).getBoundingClientRect() : null;
  if (!rect?.height && document.activeElement?.matches('input, textarea')) {
    rect = document.activeElement.getBoundingClientRect();
  }
  return rect?.height ? rect : null;
}
