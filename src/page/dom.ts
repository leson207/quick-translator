// What on a page gets translated, and how to read and write it. Only text node
// data and a few attribute values are ever changed: replacing or wrapping nodes
// is what makes frameworks such as React crash on translated pages.

export type Translatable = Element | Text;

// Never translated, nor anything inside.
const SKIP = [
  'head', 'script', 'style', 'noscript', 'template', 'code', 'pre', 'kbd', 'samp', 'var', 'svg', 'math',
  'canvas', 'iframe', '[translate="no"]', '.notranslate', '[contenteditable]:not([contenteditable="false"])',
  '.material-icons', '[class*="material-symbols"]',
].join(',');
const ATTRIBUTES = ['title', 'placeholder', 'alt'];
const ICON_FONT = /\bicon\b|icons\b|iconfont|material symbols|font ?awesome/i;
const NOT_PROSE = /^\s*(?:(?:https?:\/\/|www\.)\S+|\S+@\S+\.\S+|[a-z\d]+(?:_[a-z\d]+)+)\s*$/; // links, emails, ids

export const WATCHED_ATTRIBUTES = [...ATTRIBUTES, 'value'];

const isElement = (node: Node): node is Element => node.nodeType === Node.ELEMENT_NODE;
const isText = (node: Node): node is Text => node.nodeType === Node.TEXT_NODE;

export function isSkipped(element: Element): boolean {
  // Sites put translate="no" on the whole page to stop automatic translation.
  // Here the reader asked for it, so only parts of the page can opt out.
  if (element === document.documentElement || element === document.body) return false;
  return element.localName.startsWith('quick-translate-') || element.matches(SKIP);
}

function shadowOf(element: Element): ShadowRoot | null {
  if (!(element instanceof HTMLElement)) return null;
  try {
    return chrome.dom.openOrClosedShadowRoot(element);
  } catch {
    return element.shadowRoot; // an extension reload leaves only open roots
  }
}

export const parentOf = (node: Node): Element | null =>
  node.parentElement ?? (node.getRootNode() as Partial<ShadowRoot>).host ?? null;

const elementOf = (node: Node): Element | null => (isElement(node) ? node : parentOf(node));

export function isExcluded(node: Node): boolean {
  for (let element = elementOf(node); element; element = parentOf(element)) {
    if (isSkipped(element)) return true;
  }
  return false;
}

export interface WalkOptions {
  skip?: (element: Element) => boolean;
  onShadow?: (root: ShadowRoot) => void;
}

// Visits `node` and everything under it, through shadow roots.
export function walk(node: Node, visit: (node: Translatable) => void, options: WalkOptions = {}): void {
  const { skip = isSkipped, onShadow } = options;
  if (isText(node)) {
    visit(node);
    return;
  }
  if (isElement(node)) {
    if (skip(node)) return;
    visit(node);
    const shadow = shadowOf(node);
    if (shadow) {
      onShadow?.(shadow);
      walk(shadow, visit, options);
    }
    if (node.localName === 'textarea') return; // its text is the user's
  }
  for (let child = node.firstChild; child; child = child.nextSibling) walk(child, visit, options);
}

// The keys of a node's translatable strings: '' is a text node's data.
export function keysOf(node: Translatable): string[] {
  if (isText(node)) {
    const parent = node.parentElement;
    if (parent?.localName === 'textarea') return [];
    // Without a value attribute, an option's text is what the form submits.
    if (parent?.localName === 'option' && !parent.hasAttribute('value')) return [];
    return [''];
  }
  const keys = ATTRIBUTES.filter((name) => node.hasAttribute(name));
  // A button's value is its label, unless it has a name: then forms submit it.
  if (node.localName === 'input' && ['button', 'submit', 'reset'].includes((node as HTMLInputElement).type)
    && node.hasAttribute('value') && !node.hasAttribute('name')) keys.push('value');
  return keys;
}

export const read = (node: Translatable, key: string): string =>
  (isText(node) ? node.data : node.getAttribute(key) ?? '');

export function write(node: Translatable, key: string, value: string): void {
  if (isText(node)) node.data = value;
  else node.setAttribute(key, value);
}

export function isProse(value: string): boolean {
  return /\p{L}/u.test(value) && !NOT_PROSE.test(value);
}

// How the text is shown decides whether its line breaks matter, and icon fonts
// spell their glyphs as words ("search"), which must stay as they are.
export function styleOf(node: Translatable): { icon: boolean; keepsLines: boolean } {
  const parent = isText(node) ? parentOf(node) : null;
  if (!parent) return { icon: false, keepsLines: false }; // attributes
  const { fontFamily, whiteSpace } = getComputedStyle(parent);
  return {
    icon: ICON_FONT.test(fontFamily.split(',')[0] ?? ''),
    keepsLines: /^(pre|break-spaces)/.test(whiteSpace),
  };
}

// The nearest ancestor with a box of its own, to watch for scrolling into view.
export function blockOf(node: Translatable): Element | null {
  let element = elementOf(node);
  // Options in a closed list are never on screen; the list itself is.
  element = element?.closest('select') ?? element;
  while (element) {
    const parent = parentOf(element);
    if (!parent || !['inline', 'contents'].includes(getComputedStyle(element).display)) break;
    element = parent;
  }
  return element;
}
