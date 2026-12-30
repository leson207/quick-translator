// A host element for extension UI on someone else's page: in the top layer,
// with private styles that page scripts cannot read.
export function createHost(tag: string, sheets: CSSStyleSheet[], parent: Element = document.documentElement) {
  const host = document.createElement(tag);
  host.popover = 'manual'; // above any z-index on the page
  host.style.cssText = 'position:fixed;inset:auto;margin:0;padding:0;border:0;pointer-events:auto;'
    + 'width:max-content;height:max-content;overflow:visible;background:none';
  const root = host.attachShadow({ mode: 'closed' });
  root.adoptedStyleSheets = sheets;
  // Typing here must not trigger the page's keyboard shortcuts.
  for (const type of ['keydown', 'keyup', 'keypress']) {
    host.addEventListener(type, (event) => event.stopPropagation());
  }
  parent.append(host);
  host.showPopover();
  return { host, root };
}
