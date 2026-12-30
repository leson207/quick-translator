// Selection translation: caching, long texts and the second-language rule.
import { splitText } from './text.js';
import type { CardTranslation, TextRequest, Translation } from './types.js';

export const MAX_LENGTH = 20_000;
const PIECE_LENGTH = 4_000;

export interface TranslateOptions {
  from?: string;
  to: string;
  alternate?: string | null;
}

export interface Translator {
  // With `alternate`, auto-detected text already in `to` goes there instead.
  translate(input: string, options: TranslateOptions): Promise<CardTranslation>;
}

type Request = (input: TextRequest) => Promise<Translation>;
type Looked = Translation & { truncated: boolean };

export function createTranslator(request: Request, { cacheSize = 100 } = {}): Translator {
  // Map keeps insertion order, so its first key is the least recently used.
  // Promises are cached, so identical requests in flight are shared.
  const cache = new Map<string, Promise<Looked>>();

  function lookup(text: string, from: string, to: string): Promise<Looked> {
    const key = JSON.stringify([from, to, text]);
    let pending = cache.get(key);
    if (pending) {
      cache.delete(key);
    } else {
      pending = translateLong(request, text, from, to);
      pending.catch(() => cache.delete(key)); // failures must be retryable
    }
    cache.set(key, pending);
    const oldest = cache.keys().next().value;
    if (cache.size > cacheSize && oldest !== undefined) cache.delete(oldest);
    return pending;
  }

  return {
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

const EMPTY: Translation = { text: '', reading: '', sourceReading: '', source: '', entries: [] };

async function translateLong(request: Request, text: string, from: string, to: string): Promise<Looked> {
  const truncated = text.length > MAX_LENGTH;
  const pieces = splitText(text.slice(0, MAX_LENGTH), PIECE_LENGTH);

  const results = await Promise.all(pieces.map(async (piece): Promise<Translation> => {
    const core = piece.trim();
    if (!core) return { ...EMPTY, text: piece };
    // Google trims its output, so put the surrounding whitespace back.
    const start = piece.indexOf(core);
    const result = await request({ text: core, from, to });
    return { ...result, text: piece.slice(0, start) + result.text + piece.slice(start + core.length) };
  }));

  const [first] = results;
  if (first && results.length === 1) return { ...first, truncated };
  return {
    ...EMPTY,
    text: results.map((result) => result.text).join(''),
    source: results.find((result) => result.source)?.source ?? '',
    truncated,
  };
}
