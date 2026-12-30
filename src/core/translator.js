import { splitText } from './text.js';

export const MAX_LENGTH = 20_000;
const PIECE_LENGTH = 4_000;

// `request({ text, from, to })` performs one translation; see google.js.
export function createTranslator(request, { cacheSize = 100 } = {}) {
  // Map keeps insertion order, so its first key is the least recently used.
  // Promises are cached, so identical requests in flight are shared.
  const cache = new Map();

  function lookup(text, from, to) {
    const key = JSON.stringify([from, to, text]);
    let pending = cache.get(key);
    if (pending) {
      cache.delete(key);
    } else {
      pending = translateLong(request, text, from, to);
      pending.catch(() => cache.delete(key)); // failures must be retryable
    }
    cache.set(key, pending);
    if (cache.size > cacheSize) cache.delete(cache.keys().next().value);
    return pending;
  }

  return {
    // With `alternate`, auto-detected text already in `to` goes there instead.
    async translate(input, { from = 'auto', to, alternate }) {
      const text = input.slice(0, MAX_LENGTH + 1); // one extra marks it as truncated
      const result = await lookup(text, from, to);
      if (from === 'auto' && alternate && alternate !== to && result.source === to) {
        return { ...await lookup(text, from, alternate), to: alternate };
      }
      return { ...result, to };
    },
  };
}

async function translateLong(request, text, from, to) {
  const truncated = text.length > MAX_LENGTH;
  const pieces = splitText(text.slice(0, MAX_LENGTH), PIECE_LENGTH);

  const results = await Promise.all(pieces.map(async (piece) => {
    const core = piece.trim();
    if (!core) return { text: piece };
    // Google trims its output, so put the surrounding whitespace back.
    const [lead, trail] = [piece.slice(0, piece.indexOf(core)), piece.slice(piece.indexOf(core) + core.length)];
    const result = await request({ text: core, from, to });
    return { ...result, text: lead + result.text + trail };
  }));

  if (results.length === 1) return { ...results[0], truncated };
  return {
    text: results.map((result) => result.text).join(''),
    source: results.find((result) => result.source)?.source ?? '',
    reading: '',
    sourceReading: '',
    entries: [],
    truncated,
  };
}
