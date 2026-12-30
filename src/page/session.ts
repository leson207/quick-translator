// Translates the current document into one language until stop() puts it back.
// Text is translated as it comes near the screen, including text added later.
import { createBatcher, type BatcherStatus } from '../core/batcher.js';
import { splitText } from '../core/text.js';
import type { Batch } from '../core/types.js';
import {
  WATCHED_ATTRIBUTES, blockOf, isExcluded, isProse, keysOf, read, styleOf, walk, write, type Translatable,
} from './dom.js';

const PIECE_LENGTH = 4000;
const SETTLE_MS = 1200; // a changed string is translated once it stops changing
const COPY_MIN = 12; // shorter strings could match a translation by chance

export interface SessionStatus extends BatcherStatus {
  to: string;
  detected: string; // the page's language, '' until known
}

export interface SessionOptions {
  to: string;
  alternate?: string | undefined; // a page already written in `to` is translated to this
  request: (texts: string[], to: string) => Promise<Batch>;
  onStatus: (status: SessionStatus) => void;
}

export interface Session {
  setShowing(showing: boolean): void;
  retry(): void;
  stop(): void;
}

// Both versions of one string on the page.
interface Entry {
  original: string;
  translated: string | null; // null while waiting
}

export function createSession({ to, alternate, request, onStatus }: SessionOptions): Session {
  const entries = new WeakMap<Node, Map<string, Entry>>(); // node -> key -> entry
  const waiting = new WeakMap<Element, Set<Translatable>>(); // block -> nodes to translate once near
  const settling = new WeakMap<Node, ReturnType<typeof setTimeout>>();
  const replaced = new WeakMap<Node, number>(); // element -> when its text was last swapped out
  const originals = new Map<string, string>(); // translation -> original, to know copies of our text
  let showing = true;
  let stopped = false;
  let language = to;
  let detected = '';

  const batcher = createBatcher(send, { onStatus: (status) => onStatus({ ...status, to: language, detected }) });

  async function send(texts: string[]): Promise<string[]> {
    const reply = await request(texts, language);
    if (!detected) {
      detected = mainLanguage(texts, reply.detected);
      if (alternate && alternate !== language && detected === language) {
        language = alternate;
        return send(texts);
      }
    }
    return reply.translations;
  }

  const visibility = new IntersectionObserver((seen) => {
    for (const { target, isIntersecting } of seen) {
      if (!isIntersecting) continue;
      visibility.unobserve(target);
      const nodes = waiting.get(target);
      waiting.delete(target);
      nodes?.forEach(translate);
    }
  }, { rootMargin: `${innerHeight}px 0px`, scrollMargin: `${innerHeight}px` }); // one screen ahead

  // Restarts the node's timer, so clocks and counters are left alone.
  function watchLater(node: Translatable): void {
    clearTimeout(settling.get(node));
    settling.set(node, setTimeout(() => watch(node), SETTLE_MS));
  }

  // True when this element's text is being replaced over and over.
  function churning(element: Node): boolean {
    const last = replaced.get(element);
    replaced.set(element, performance.now());
    return last !== undefined && performance.now() - last < SETTLE_MS;
  }

  const changes = new MutationObserver((mutations) => {
    for (const { type, target, attributeName, addedNodes, removedNodes } of mutations) {
      if (type === 'childList') {
        for (const node of addedNodes) {
          if (isExcluded(node)) continue;
          // `textContent = ...` swaps the text node instead of editing it.
          if (node.nodeType === Node.TEXT_NODE && removedNodes.length && churning(target)) watchLater(node as Text);
          else discover(node);
        }
        continue;
      }
      const node = target as Translatable;
      const key = attributeName ?? '';
      const entry = entries.get(node)?.get(key);
      if (entry) {
        const value = read(node, key);
        if (value === entry.translated) continue; // our own write
        if (value === entry.original) sync(node, key, entry); // the page put its own text back
        else watchLater(node);
      } else if (!isExcluded(node)) {
        watch(node);
      }
    }
  });

  function observe(root: Node): void {
    changes.observe(root, {
      subtree: true, childList: true, characterData: true, attributeFilter: WATCHED_ATTRIBUTES,
    });
  }

  function discover(root: Node): void {
    walk(root, watch, { onShadow: observe });
  }

  // Waits for the node to come near the screen.
  function watch(node: Translatable): void {
    if (stopped || !node.isConnected) return;
    let wanted = false;
    for (const key of keysOf(node)) {
      const value = read(node, key);
      const entry = entries.get(node)?.get(key);
      const source = originals.get(value);
      if (entry && (value === entry.original || value === entry.translated)) {
        sync(node, key, entry); // moved within the page: already known
      } else if (source !== undefined) {
        // The page rebuilt this from translated text; remember what it came from.
        sync(node, key, remember(node, key, { original: source, translated: value }));
      } else if (isProse(value)) {
        wanted = true;
      }
    }
    const block = wanted ? blockOf(node) : null;
    if (!block) return;
    let nodes = waiting.get(block);
    if (!nodes) waiting.set(block, nodes = new Set());
    nodes.add(node);
    visibility.observe(block);
  }

  function translate(node: Translatable): void {
    if (stopped || !node.isConnected) return;
    for (const key of keysOf(node)) {
      const original = read(node, key);
      const known = entries.get(node)?.get(key);
      if (known && (original === known.original || original === known.translated)) continue;
      if (!isProse(original)) continue;
      const { icon, keepsLines } = styleOf(node);
      if (icon) continue;

      const entry = remember(node, key, { original, translated: null });
      translateString(original, keepsLines).then((translated) => {
        // Dropped if the page changed the text while we waited.
        if (stopped || entries.get(node)?.get(key) !== entry || read(node, key) !== original) return;
        entry.translated = translated;
        if (translated !== original && translated.length >= COPY_MIN) originals.set(translated, original);
        sync(node, key, entry);
      });
    }
  }

  function remember(node: Translatable, key: string, entry: Entry): Entry {
    let keys = entries.get(node);
    if (!keys) entries.set(node, keys = new Map());
    keys.set(key, entry);
    return entry;
  }

  // Translates line by line, keeping the whitespace around each.
  async function translateString(value: string, keepsLines: boolean): Promise<string> {
    const all = keepsLines ? value.split('\n') : [value.replace(/[ \t\r\n\f]+/g, ' ')];
    const done = await Promise.all(all.map(async (line) => {
      const core = line.trim();
      if (!isProse(core)) return line;
      const pieces = splitText(core, PIECE_LENGTH).map((piece) => piece.trim()).filter(Boolean);
      const translated = (await Promise.all(pieces.map((piece) => batcher.translate(piece)))).join(' ');
      return line.replace(core, () => translated);
    }));
    return done.join('\n');
  }

  // Puts whichever version the reader asked to see into the node.
  function sync(node: Translatable, key: string, { original, translated }: Entry): void {
    if (translated === null) return;
    const [from, into] = showing ? [original, translated] : [translated, original];
    if (from !== into && read(node, key) === from) write(node, key, into);
  }

  function syncAll(): void {
    walk(document.documentElement, (node) => {
      entries.get(node)?.forEach((entry, key) => sync(node, key, entry));
    }, { skip: () => false });
  }

  observe(document.documentElement);
  discover(document.body);

  return {
    setShowing(value) {
      showing = value;
      syncAll();
    },
    retry: () => batcher.retry(),
    stop() {
      showing = false;
      stopped = true;
      changes.disconnect();
      visibility.disconnect();
      batcher.stop();
      syncAll();
    },
  };
}

// The language most of the characters are in.
function mainLanguage(texts: string[], detected: string[]): string {
  const weight = new Map<string, number>();
  texts.forEach((text, index) => {
    const language = detected[index] ?? '';
    weight.set(language, (weight.get(language) ?? 0) + text.length);
  });
  return [...weight].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
}
