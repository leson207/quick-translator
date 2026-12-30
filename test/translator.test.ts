import assert from 'node:assert/strict';
import { test } from 'node:test';
import { splitText } from '../src/core/text.js';
import { MAX_LENGTH, createTranslator } from '../src/core/translator.js';
import type { TextRequest, Translation } from '../src/core/types.js';

// Pretends to be Google: detects `source` and upper-cases the text.
function fakeRequest(source = 'en') {
  const calls: TextRequest[] = [];
  const request = async (args: TextRequest): Promise<Translation> => {
    calls.push(args);
    return { text: args.text.toUpperCase(), source, reading: '', sourceReading: '', entries: [] };
  };
  return { calls, request };
}

test('splitText keeps every character and respects the limit', () => {
  const text = `${'A sentence here. '.repeat(40)}\n${'x'.repeat(300)} ${'word '.repeat(80)}`;
  const pieces = splitText(text, 100);
  assert.equal(pieces.join(''), text);
  assert.ok(pieces.every((piece) => piece.length <= 100));
  assert.equal(pieces[0]?.at(-2), '.', 'cuts after a sentence');
});

test('splitText never cuts a surrogate pair', () => {
  const pieces = splitText(`a${'😀'.repeat(10)}`, 6);
  assert.ok(pieces.every((piece) => piece.isWellFormed()));
});

test('identical requests are shared and cached', async () => {
  const { calls, request } = fakeRequest();
  const translator = createTranslator(request);
  await Promise.all([translator.translate('hi', { to: 'vi' }), translator.translate('hi', { to: 'vi' })]);
  await translator.translate('hi', { to: 'vi' });
  assert.equal(calls.length, 1);
});

test('the least recently used entry is evicted', async () => {
  const { calls, request } = fakeRequest();
  const translator = createTranslator(request, { cacheSize: 2 });
  for (const text of ['a', 'b', 'a', 'c', 'a', 'b']) await translator.translate(text, { to: 'vi' });
  assert.deepEqual(calls.map((call) => call.text), ['a', 'b', 'c', 'b']);
});

test('failures are not cached', async () => {
  let attempts = 0;
  const translator = createTranslator(async () => {
    if (++attempts === 1) throw new Error('offline');
    return { text: 'ok', source: 'en', reading: '', sourceReading: '', entries: [] };
  });
  await assert.rejects(translator.translate('hi', { to: 'vi' }), /offline/);
  assert.equal((await translator.translate('hi', { to: 'vi' })).text, 'ok');
});

test('text already in the target language goes to the alternate', async () => {
  const translator = createTranslator(fakeRequest('vi').request);
  assert.equal((await translator.translate('chào', { to: 'vi', alternate: 'en' })).to, 'en');
  assert.equal((await translator.translate('chào', { to: 'vi' })).to, 'vi', 'manual choice is kept');
  assert.equal((await translator.translate('chào', { from: 'fr', to: 'vi', alternate: 'en' })).to, 'vi');
});

test('long text is sent in pieces and rejoined with its line breaks', async () => {
  const { calls, request } = fakeRequest();
  const text = `${'one two. '.repeat(400)}\n\n${'three four. '.repeat(300)}`.trim();
  const result = await createTranslator(request).translate(text, { to: 'vi' });
  assert.ok(calls.length > 1);
  assert.equal(result.text, text.toUpperCase());
  assert.equal(result.truncated, false);
});

test('very long text is truncated and says so', async () => {
  const result = await createTranslator(fakeRequest().request).translate('a '.repeat(MAX_LENGTH), { to: 'vi' });
  assert.equal(result.truncated, true);
  assert.ok(result.text.length <= MAX_LENGTH);
});
