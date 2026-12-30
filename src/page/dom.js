// What on a page gets translated, and how to read and write it. Only text node
// data and a few attribute values are ever changed: replacing or wrapping nodes
// is what makes frameworks such as React crash on translated pages.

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

export function isSkipped(element) {
  // Sites put translate="no" on the whole page to stop automatic translation.
  // Here the reader asked for it, so only parts of the page can opt out.
  if (element === document.documentElement || element === document.body) return false;
  return element.localName.startsWith('quick-translate-') || element.matches(SKIP);
}

const shadowOf = (element) => {
  if (!(element instanceof HTMLElement)) return null;
  try {
    return chrome.dom.openOrClosedShadowRoot(element);
  } catch {
    return element.shadowRoot; // an extension reload leaves only open roots
  }
};

export const parentOf = (node) => node.parentElement ?? node.getRootNode().host ?? null;

export function isExcluded(node) {
  for (let element = node.nodeType === Node.ELEMENT_NODE ? node : parentOf(node); element; element = parentOf(element)) {
    if (isSkipped(element)) return true;
  }
  return false;
}

// Visits `node` and everything under it, through shadow roots.
export function walk(node, visit, { skip = isSkipped, onShadow } = {}) {
  if (node.nodeType === Node.ELEMENT_NODE) {
    if (skip(node)) return;
    visit(node);
    const shadow = shadowOf(node);
    if (shadow) {
      onShadow?.(shadow);
      walk(shadow, visit, { skip, onShadow });
    }
    if (node.localName === 'textarea') return; // its text is the user's
  } else if (node.nodeType === Node.TEXT_NODE) {
    visit(node);
    return;
  }
  for (let child = node.firstChild; child; child = child.nextSibling) walk(child, visit, { skip, onShadow });
}

// The keys of a node's translatable strings: '' is a text node's data.
export function keysOf(node) {
  if (node.nodeType === Node.TEXT_NODE) {
    const parent = node.parentElement;
    if (parent?.localName === 'textarea') return [];
    // Without a value attribute, an option's text is what the form submits.
    if (parent?.localName === 'option' && !parent.hasAttribute('value')) return [];
    return [''];
  }
  const keys = ATTRIBUTES.filter((name) => node.hasAttribute(name));
  // A button's value is its label, unless it has a name: then forms submit it.
  if (node.localName === 'input' && ['button', 'submit', 'reset'].includes(node.type)
    && node.hasAttribute('value') && !node.hasAttribute('name')) keys.push('value');
  return keys;
}

export const read = (node, key) => (key ? node.getAttribute(key) : node.data);

export function write(node, key, value) {
  if (key) node.setAttribute(key, value);
  else node.data = value;
}

export function isProse(value) {
  return /\p{L}/u.test(value) && !NOT_PROSE.test(value);
}

// How the text is shown decides whether its line breaks matter, and icon fonts
// spell their glyphs as words ("search"), which must stay as they are.
export function styleOf(node, key) {
  const element = key ? node : parentOf(node);
  const style = element && getComputedStyle(element);
  return {
    icon: !key && ICON_FONT.test(style?.fontFamily.split(',')[0] ?? ''),
    keepsLines: !key && /^(pre|break-spaces)/.test(style?.whiteSpace ?? ''),
  };
}

// The nearest ancestor with a box of its own, to watch for scrolling into view.
export function blockOf(node) {
  let element = node.nodeType === Node.ELEMENT_NODE ? node : parentOf(node);
  // Options in a closed list are never on screen; the list itself is.
  element = element?.closest('select') ?? element;
  while (element && parentOf(element) && ['inline', 'contents'].includes(getComputedStyle(element).display)) {
    element = parentOf(element);
  }
  return element;
}
