// The only file that knows about Google. To use another provider, export the
// same two functions from a new file and pass them in from background/index.js.
//
// These endpoints are unofficial and get blocked from time to time, so each
// function has more than one way in and remembers the one that last worked.

const ENDPOINT = 'https://translate.googleapis.com/translate_a';
const DATA = ['t', 'bd', 'rm']; // translation, dictionary, pronunciation
const TERMS_PER_ENTRY = 6;

// Google answered, but not usefully: another way in may still work.
class Refused extends Error {}

// Translates one text, with pronunciation and dictionary where Google has them.
export const googleTranslate = createRoutes([
  single('at', DATA),
  single('gtx', DATA),
  plain(),
]);

// Translates many single-line texts at once. Returns them in order, with the
// language Google detected for each.
export const googleTranslateBatch = createRoutes([
  list('dict-chrome-ex'),
  lines('at'),
  lines('gtx'),
]);

// Tries the route that last worked, then the others.
export function createRoutes(routes) {
  let preferred = 0;
  return async (input, options) => {
    let failure;
    for (let step = 0; step < routes.length; step++) {
      const index = (preferred + step) % routes.length;
      try {
        const result = await routes[index](input, options);
        preferred = index;
        return result;
      } catch (error) {
        if (!(error instanceof Refused)) throw error; // no connection: stop here
        failure ??= error;
      }
    }
    throw failure;
  };
}

async function request(path, query, body, { fetch = globalThis.fetch, timeoutMs = 8000 } = {}) {
  let response;
  try {
    response = await fetch(`${ENDPOINT}/${path}?${new URLSearchParams(query)}`, {
      method: 'POST',
      body: new URLSearchParams(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw new Error(error.name === 'TimeoutError'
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

function single(client, data) {
  return async ({ text, from, to }, options) => {
    const query = [['client', client], ['dj', '1'], ...data.map((dt) => ['dt', dt])];
    return parseResponse(await request('single', query, { sl: from, tl: to, q: text }, options));
  };
}

// The list endpoint, one `q` per text.
export function list(client) {
  return async ({ texts, from, to }, options) => {
    const body = [['sl', from], ['tl', to], ...texts.map((text) => ['q', text])];
    const data = await request('t', { client, format: 'text' }, body, options);
    const { translations, detected } = parseList(data, texts.length, from);
    // The reply may arrive HTML-escaped. Decode only what can't be the author's own.
    return { translations: translations.map((text, i) => (texts[i].includes('&') ? text : unescape(text))), detected };
  };
}

// Selection fallback when `single` is blocked: translation only.
function plain() {
  const translate = list('dict-chrome-ex');
  return async ({ text, from, to }, options) => {
    const { translations, detected } = await translate({ texts: [text], from, to }, options);
    return { text: translations[0], reading: '', sourceReading: '', source: detected[0], entries: [] };
  };
}

// Batch fallback: `single` takes one text, so send one per line.
export function lines(client) {
  const translate = single(client, ['t']);
  return async function batch({ texts, from, to }, options) {
    const { text, source } = await translate({ text: texts.join('\n'), from, to }, options);
    const translations = text.split('\n').map((line) => line.trim());
    if (translations.length === texts.length && translations.every(Boolean)) {
      return { translations, detected: texts.map(() => source) };
    }
    if (texts.length === 1) {
      if (!text.trim()) throw new Refused('Google sent an empty translation.');
      return { translations: [translations.join(' ').trim()], detected: [source] };
    }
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

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

const unescape = (text) => text.replace(/&(?:#(\d{1,6})|(amp|lt|gt|quot|apos));/g,
  (entity, code, name) => (name ? NAMED[name] : String.fromCodePoint(Number(code))));

// With sl=auto each row is [translation, language]; otherwise a plain string.
export function parseList(data, count, from) {
  // One text with sl=auto may come back without the outer array.
  const flat = count === 1 && from === 'auto' && data?.length === 2 && data.every((value) => typeof value === 'string');
  const rows = flat ? [data] : data;
  const translations = Array.isArray(rows) ? rows.map((row) => (Array.isArray(row) ? row[0] : row)) : [];
  if (translations.length !== count || !translations.every((text) => typeof text === 'string' && text.trim())) {
    throw new Refused('Google sent an unexpected reply.');
  }
  return { translations, detected: rows.map((row) => (Array.isArray(row) ? row[1] ?? '' : '')) };
}

// Every field is optional: Google omits whatever does not apply.
export function parseResponse(data) {
  const sentences = data?.sentences ?? [];
  const join = (key) => sentences.map((sentence) => sentence[key] ?? '').join('');
  return {
    text: join('trans'),
    reading: join('translit'), // pronunciation of the translation
    sourceReading: join('src_translit'),
    source: data?.src ?? '',
    entries: (data?.dict ?? [])
      .map(({ pos = '', terms = [] }) => ({ pos, terms: terms.slice(0, TERMS_PER_ENTRY) }))
      .filter((entry) => entry.terms.length),
  };
}
