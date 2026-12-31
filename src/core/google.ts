// The only file that knows about Google. To use another provider, export the
// same two functions from a new file and use them in background/index.ts.
//
// These endpoints are unofficial and get blocked from time to time, so each
// function has more than one way in and remembers the one that last worked.
import type { Batch, BatchRequest, FetchOptions, Provider, TextRequest, Translation } from './types.js';

const ENDPOINT = 'https://translate.googleapis.com/translate_a';
const DATA = ['t', 'bd', 'rm']; // translation, dictionary, pronunciation
const TERMS_PER_ENTRY = 6;
const NAMED_ENTITIES: Partial<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

type Params = [string, string][];

interface RawResponse {
  sentences?: Partial<Record<'trans' | 'translit' | 'src_translit', string>>[];
  dict?: { pos?: string; terms?: string[] }[];
  src?: string;
}

// Google answered, but not usefully: another way in may still work.
class Refused extends Error {}

// Translates one text, with pronunciation and dictionary where Google has them.
export const googleTranslate: Provider<TextRequest, Translation> = createRoutes([
  single('at', DATA),
  single('gtx', DATA),
  plain(),
]);

// Translates many single-line texts at once, in order.
export const googleTranslateBatch: Provider<BatchRequest, Batch> = createRoutes([
  list('dict-chrome-ex'),
  lines('at'),
  lines('gtx'),
]);

// Tries the route that last worked, then the others.
export function createRoutes<Input, Output>(routes: readonly Provider<Input, Output>[]): Provider<Input, Output> {
  let preferred = 0;
  return async (input, options) => {
    let failure: Refused | undefined;
    for (const route of [...routes.slice(preferred), ...routes.slice(0, preferred)]) {
      try {
        const result = await route(input, options);
        preferred = routes.indexOf(route);
        return result;
      } catch (error) {
        if (!(error instanceof Refused)) throw error; // no connection: stop here
        failure ??= error;
      }
    }
    throw failure ?? new Error('No way to reach Google Translate.');
  };
}

async function request(
  path: 'single' | 't',
  query: Params,
  body: Params,
  { fetch = globalThis.fetch, timeoutMs = 8000 }: FetchOptions = {},
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`${ENDPOINT}/${path}?${new URLSearchParams(query)}`, {
      method: 'POST',
      body: new URLSearchParams(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw new Error((error as Error).name === 'TimeoutError'
      ? 'Google Translate took too long to answer.'
      : 'Could not reach Google Translate. Check your connection.');
  }
  if (!response.ok) {
    throw new Refused(response.status === 429
      ? 'Google is limiting requests. Wait a few minutes, then retry.'
      : `Google Translate returned HTTP ${response.status}.`);
  }
  // A block or CAPTCHA page arrives as HTML with status 200.
  return response.json().catch(() => {
    throw new Refused('Google sent an unreadable reply. Wait a few minutes, then retry.');
  });
}

function single(client: string, data: readonly string[]): Provider<TextRequest, Translation> {
  return async ({ text, from, to }, options) => {
    const query: Params = [['client', client], ['dj', '1'], ...data.map((dt): [string, string] => ['dt', dt])];
    const result = parseResponse(await request('single', query, [['sl', from], ['tl', to], ['q', text]], options));
    if (!result.text.trim()) throw new Refused('Google sent an empty translation.');
    return result;
  };
}

// The list endpoint, one `q` per text.
export function list(client: string): Provider<BatchRequest, Batch> {
  return async ({ texts, from, to }, options) => {
    const body: Params = [['sl', from], ['tl', to], ...texts.map((text): [string, string] => ['q', text])];
    const data = await request('t', [['client', client], ['format', 'text']], body, options);
    const { translations, detected } = parseList(data, texts.length, from);
    // The reply may arrive HTML-escaped. Decode only what can't be the author's own.
    return {
      translations: translations.map((text, i) => (texts[i]?.includes('&') ? text : unescapeHtml(text))),
      detected,
    };
  };
}

// Selection fallback when `single` is blocked: translation only.
function plain(): Provider<TextRequest, Translation> {
  const translate = list('dict-chrome-ex');
  return async ({ text, from, to }, options) => {
    const { translations, detected } = await translate({ texts: [text], from, to }, options);
    return { text: translations[0] ?? '', reading: '', sourceReading: '', source: detected[0] ?? '', entries: [] };
  };
}

// Batch fallback: `single` takes one text, so send one per line.
export function lines(client: string): Provider<BatchRequest, Batch> {
  const translate = single(client, ['t']);
  return async function batch({ texts, from, to }, options): Promise<Batch> {
    const { text, source } = await translate({ text: texts.join('\n'), from, to }, options);
    const translations = text.split('\n').map((line) => line.trim());
    if (translations.length === texts.length && translations.every(Boolean)) {
      return { translations, detected: texts.map(() => source) };
    }
    if (texts.length === 1) return { translations: [translations.join(' ').trim()], detected: [source] };
    // Google merged or split lines, so they can't be matched up: halve and retry.
    const half = texts.length >> 1;
    const first = await batch({ texts: texts.slice(0, half), from, to }, options);
    const rest = await batch({ texts: texts.slice(half), from, to }, options);
    return {
      translations: first.translations.concat(rest.translations),
      detected: first.detected.concat(rest.detected),
    };
  };
}

const isText = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';

// With sl=auto each row is [translation, language]; otherwise a plain string.
export function parseList(data: unknown, count: number, from: string): Batch {
  const reply: unknown[] = Array.isArray(data) ? data : [];
  // One text with sl=auto may come back without the outer array.
  const flat = count === 1 && from === 'auto' && reply.length === 2 && reply.every((value) => typeof value === 'string');
  const rows = flat ? [reply] : reply;
  const translations = rows.map((row): unknown => (Array.isArray(row) ? row[0] : row));
  if (translations.length !== count || !translations.every(isText)) {
    throw new Refused('Google sent an unexpected reply.');
  }
  return { translations, detected: rows.map((row) => (Array.isArray(row) && isText(row[1]) ? row[1] : '')) };
}

// Every field is optional: Google omits whatever does not apply.
export function parseResponse(data: unknown): Translation {
  const raw = (data ?? {}) as RawResponse;
  const join = (key: 'trans' | 'translit' | 'src_translit') =>
    (raw.sentences ?? []).map((sentence) => sentence[key] ?? '').join('');
  return {
    text: join('trans'),
    reading: join('translit'),
    sourceReading: join('src_translit'),
    source: raw.src ?? '',
    entries: (raw.dict ?? [])
      .map(({ pos = '', terms = [] }) => ({ pos, terms: terms.slice(0, TERMS_PER_ENTRY) }))
      .filter((entry) => entry.terms.length),
  };
}

function unescapeHtml(text: string): string {
  return text.replace(/&(?:#(\d{1,6})|(amp|lt|gt|quot|apos));/g, (entity, code?: string, name?: string) =>
    (name ? NAMED_ENTITIES[name] ?? entity : String.fromCodePoint(Number(code))));
}
