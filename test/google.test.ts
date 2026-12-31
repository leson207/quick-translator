import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRoutes, googleTranslate, lines, list, parseList, parseResponse } from '../src/core/google.js';
import type { FetchOptions } from '../src/core/types.js';

const reply = (body: string, status = 200) => async () => new Response(body, { status });
const request = { text: 'hello', from: 'auto', to: 'vi' };

test('sends the text in the body and the options in the URL', async () => {
  let sent: { url: URL; body: string } | undefined;
  await googleTranslate(request, {
    fetch: async (url, options) => {
      sent = { url: new URL(url), body: String(options.body) };
      return new Response('{"sentences":[{"trans":"chào"}]}');
    },
  });
  assert.deepEqual(sent?.url.searchParams.getAll('dt'), ['t', 'bd', 'rm']);
  assert.equal(sent?.body, 'sl=auto&tl=vi&q=hello');
});

test('reads translation, pronunciation and dictionary', () => {
  const result = parseResponse({
    sentences: [{ trans: 'xin ' }, { trans: 'chào' }, { src_translit: 'həˈlō' }],
    dict: [{ pos: 'noun', terms: ['a', 'b'] }, { pos: 'verb', terms: [] }],
    src: 'en',
  });
  assert.equal(result.text, 'xin chào');
  assert.equal(result.sourceReading, 'həˈlō');
  assert.deepEqual(result.entries, [{ pos: 'noun', terms: ['a', 'b'] }]);
});

test('tolerates a reply with nothing in it', () => {
  assert.equal(parseResponse({}).text, '');
});

test('explains failures in plain words', async () => {
  const cases: [FetchOptions['fetch'], RegExp][] = [
    [reply('', 429), /limiting requests/],
    [reply('', 500), /HTTP 500/],
    [reply('<html>captcha</html>'), /unreadable/],
    [async () => { throw new TypeError('Failed to fetch'); }, /Check your connection/],
    [async () => { throw new DOMException('slow', 'TimeoutError'); }, /too long/],
  ];
  for (const [fetch, message] of cases) await assert.rejects(googleTranslate(request, { fetch: fetch! }), message);
});

test('tries the second client when the first is refused', async () => {
  let calls = 0;
  const result = await googleTranslate(request, {
    fetch: async () => (++calls === 1
      ? new Response('', { status: 403 })
      : new Response('{"sentences":[{"trans":"chào"}]}')),
  });
  assert.equal(result.text, 'chào');
});

test('an empty reply counts as refused, not as a translation', async () => {
  let calls = 0;
  const result = await googleTranslate(request, {
    fetch: async () => new Response(++calls === 1 ? '{}' : '{"sentences":[{"trans":"chào"}]}'),
  });
  assert.equal(result.text, 'chào');
  await assert.rejects(googleTranslate(request, { fetch: reply('{}') }), /empty translation|unexpected reply/);
});

const batch = { texts: ['one', 'two', 'three'], from: 'auto', to: 'vi' };
const json = (value: unknown) => new Response(JSON.stringify(value));
const endpoint = (url: string) => { const u = new URL(url); return `${u.pathname.split('/').pop()} ${u.searchParams.get('client')}`; };
const sent = (init: RequestInit) => init.body as URLSearchParams;
const rows = (body: URLSearchParams) => body.getAll('q').map((q) => [`vi:${q}`, 'en']);
const joined = (body: URLSearchParams) => json({ sentences: [{ trans: body.get('q')!.split('\n').map((q) => `vi:${q}`).join('\n') }], src: 'en' });

test('batch: one q per text, with the detected languages', async () => {
  const translate = createRoutes([list('dict-chrome-ex')]);
  const result = await translate(batch, { fetch: async (_url, init) => json(rows(sent(init))) });
  assert.deepEqual(result, { translations: ['vi:one', 'vi:two', 'vi:three'], detected: ['en', 'en', 'en'] });
});

test('batch: reads every reply shape', () => {
  assert.deepEqual(parseList(['a', 'b'], 2, 'en').translations, ['a', 'b']);
  assert.deepEqual(parseList(['a', 'en'], 1, 'auto'), { translations: ['a'], detected: ['en'] });
  assert.throws(() => parseList([['']], 1, 'auto'), /unexpected/);
  assert.throws(() => parseList([['a', 'en']], 2, 'auto'), /unexpected/);
  assert.throws(() => parseList({ error: 1 }, 1, 'auto'), /unexpected/);
});

test('batch: falls back when refused, then stays on what worked', async () => {
  const seen: string[] = [];
  const translate = createRoutes([list('dict-chrome-ex'), lines('at')]);
  const fetch = async (url: string, init: RequestInit) => {
    seen.push(endpoint(url));
    return url.includes('/t?') ? new Response('', { status: 429 }) : joined(sent(init));
  };
  assert.deepEqual((await translate(batch, { fetch })).translations, ['vi:one', 'vi:two', 'vi:three']);
  await translate(batch, { fetch });
  assert.deepEqual(seen, ['t dict-chrome-ex', 'single at', 'single at']);
});

test('batch: halves until merged lines can be matched again', async () => {
  let calls = 0;
  const translate = createRoutes([lines('at')]);
  const fetch = async (_url: string, init: RequestInit) => {
    calls++;
    const body = sent(init);
    const q = body.get('q')!;
    // merges any request of more than two lines into one
    return q.split('\n').length > 2 ? json({ sentences: [{ trans: 'merged' }], src: 'en' }) : joined(body);
  };
  assert.deepEqual((await translate(batch, { fetch })).translations, ['vi:one', 'vi:two', 'vi:three']);
  assert.equal(calls, 3);
});

test('batch: a lost connection is not retried on other routes', async () => {
  let calls = 0;
  const translate = createRoutes([list('dict-chrome-ex'), lines('at')]);
  await assert.rejects(translate(batch, { fetch: async () => { calls++; throw new TypeError('x'); } }), /connection/);
  assert.equal(calls, 1);
});

test('selection still works when both single routes are blocked', async () => {
  const result = await googleTranslate(request, {
    fetch: async (url: string) => (url.includes('/single?') ? new Response('', { status: 429 }) : json([['chào', 'en']])),
  });
  assert.equal(result.text, 'chào');
  assert.equal(result.source, 'en');
});

test('batch: undoes HTML escaping unless the source had an ampersand', async () => {
  const translate = createRoutes([list('dict-chrome-ex')]);
  const fetch = async () => json([['don&#39;t &lt;stop&gt;', 'vi'], ['a &amp; b', 'vi']]);
  const result = await translate({ texts: ['x', 'y &amp; z'], from: 'auto', to: 'en' }, { fetch });
  assert.deepEqual(result.translations, ["don't <stop>", 'a &amp; b']);
});
