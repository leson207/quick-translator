// Translates the current document into one language until stop() puts it back.
// Text is translated as it comes near the screen, including text added later.
import { createBatcher } from '../core/batcher.js';
import { splitText } from '../core/text.js';
import {
  WATCHED_ATTRIBUTES, blockOf, isExcluded, isProse, keysOf, read, styleOf, walk, write,
} from './dom.js';

const PIECE_LENGTH = 4000;
const SETTLE_MS = 1200; // a changed string is translated once it stops changing
const COPY_MIN = 12; // shorter strings could match a translation by chance

// `request(texts, to)` resolves to { translations, detected }.
// With `alternate`, a page already written in `to` is translated to that instead.
export function createSession({ to, alternate, request, onStatus }) {
  const records = new WeakMap(); // node -> { key: { original, translated } }
  const waiting = new WeakMap(); // block -> nodes to translate once it is near
  const settling = new WeakMap(); // node -> timer
  const replaced = new WeakMap(); // element -> when its text was last swapped out
  const originals = new Map(); // translation -> original, to know copies of our text
  let showing = true;
  let stopped = false;
  let language = to;
  let detected = '';

  const batcher = createBatcher(send, { onStatus: (status) => onStatus({ ...status, to: language, detected }) });

  async function send(texts) {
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

  const visibility = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      visibility.unobserve(target);
      const nodes = waiting.get(target);
      waiting.delete(target);
      nodes?.forEach(translate);
    }
  }, { rootMargin: `${innerHeight}px 0px`, scrollMargin: `${innerHeight}px` }); // one screen ahead

  // Restarts the node's timer, so clocks and counters are left alone.
  function watchLater(node) {
    clearTimeout(settling.get(node));
    settling.set(node, setTimeout(() => watch(node), SETTLE_MS));
  }

  // True when this element's text is being replaced over and over.
  function churning(element) {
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
          if (node.nodeType === Node.TEXT_NODE && removedNodes.length && churning(target)) watchLater(node);
          else discover(node);
        }
        continue;
      }
      const key = attributeName ?? '';
      const record = records.get(target)?.[key];
      if (record) {
        const value = read(target, key);
        if (value === record.translated) continue; // our own write
        if (value === record.original) { // the page put its own text back
          sync(target, key, record);
          continue;
        }
        watchLater(target);
      } else if (!isExcluded(target)) {
        watch(target);
      }
    }
  });

  function observe(root) {
    changes.observe(root, {
      subtree: true, childList: true, characterData: true, attributeFilter: WATCHED_ATTRIBUTES,
    });
  }

  function discover(root) {
    walk(root, watch, { onShadow: observe });
  }

  // Waits for the node to come near the screen.
  function watch(node) {
    if (stopped || !node.isConnected) return;
    let wanted = false;
    for (const key of keysOf(node)) {
      const value = read(node, key);
      const record = records.get(node)?.[key];
      if (record && (value === record.original || value === record.translated)) {
        sync(node, key, record); // moved within the page: already known
      } else if (originals.has(value)) {
        // The page rebuilt this from translated text; remember what it came from.
        sync(node, key, remember(node, key, originals.get(value), value));
      } else if (isProse(value)) {
        wanted = true;
      }
    }
    const block = wanted && blockOf(node);
    if (!block) return;
    let nodes = waiting.get(block);
    if (!nodes) waiting.set(block, nodes = new Set());
    nodes.add(node);
    visibility.observe(block);
  }

  function translate(node) {
    if (stopped || !node.isConnected) return;
    for (const key of keysOf(node)) {
      const original = read(node, key);
      const known = records.get(node)?.[key];
      if (known && (original === known.original || original === known.translated)) continue;
      if (!isProse(original)) continue;
      const { icon, keepsLines } = styleOf(node, key);
      if (icon) continue;

      const record = remember(node, key, original, null);
      translateString(original, keepsLines).then((translated) => {
        // Dropped if the page changed the text while we waited.
        if (stopped || records.get(node)?.[key] !== record || read(node, key) !== original) return;
        record.translated = translated;
        if (translated !== original && translated.length >= COPY_MIN) originals.set(translated, original);
        sync(node, key, record);
      });
    }
  }

  function remember(node, key, original, translated) {
    const record = { original, translated };
    records.set(node, { ...records.get(node), [key]: record });
    return record;
  }

  // Translates line by line, keeping the whitespace around each.
  async function translateString(value, keepsLines) {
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
  function sync(node, key, { original, translated }) {
    if (translated === null) return;
    const [from, into] = showing ? [original, translated] : [translated, original];
    if (from !== into && read(node, key) === from) write(node, key, into);
  }

  function syncAll() {
    walk(document.documentElement, (node) => {
      for (const [key, record] of Object.entries(records.get(node) ?? {})) sync(node, key, record);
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
function mainLanguage(texts, detected) {
  const weight = new Map();
  texts.forEach((text, index) => {
    weight.set(detected[index], (weight.get(detected[index]) ?? 0) + text.length);
  });
  return [...weight].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
}
