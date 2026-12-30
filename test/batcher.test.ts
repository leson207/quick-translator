import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { createBatcher, type BatcherStatus } from '../src/core/batcher.js';

const quick = { delay: 1, spacing: 1 };
const upper = (seen: string[][]) => async (texts: string[]) => {
  seen.push(texts);
  return texts.map((text) => text.toUpperCase());
};

test('groups requests, keeps their order and asks for each text once', async () => {
  const seen: string[][] = [];
  const batcher = createBatcher(upper(seen), quick);
  const results = await Promise.all(['a', 'b', 'a', 'c'].map((text) => batcher.translate(text)));
  assert.deepEqual(results, ['A', 'B', 'A', 'C']);
  assert.deepEqual(seen, [['a', 'b', 'c']]);
  assert.equal(await batcher.translate('b'), 'B');
  assert.equal(seen.length, 1);
});

test('limits each batch by items and characters', async () => {
  const seen: string[][] = [];
  const batcher = createBatcher(upper(seen), { ...quick, maxItems: 2, maxChars: 5 });
  await Promise.all(['aa', 'bb', 'cc', 'dddddddd', 'e'].map((text) => batcher.translate(text)));
  assert.deepEqual(seen, [['aa', 'bb'], ['cc'], ['dddddddd'], ['e']]);
});

test('sends one request first, then at most two at a time', async () => {
  let active = 0;
  const peaks: number[] = [];
  const batcher = createBatcher(async (texts: string[]) => {
    peaks.push(++active);
    await sleep(15);
    active--;
    return texts;
  }, { ...quick, maxItems: 1 });
  await Promise.all(['a', 'b', 'c', 'd', 'e'].map((text) => batcher.translate(text)));
  assert.equal(peaks[0], 1);
  assert.equal(Math.max(...peaks), 2);
});

test('keeps a failed batch until retry', async () => {
  let fail = true;
  const statuses: BatcherStatus[] = [];
  const batcher = createBatcher(async (texts: string[]) => {
    if (fail) throw new Error('blocked');
    return texts;
  }, { ...quick, onStatus: (status) => statuses.push(status) });
  const result = batcher.translate('a');
  await sleep(20);
  assert.deepEqual(statuses.at(-1), { busy: false, error: 'blocked' });
  fail = false;
  batcher.retry();
  assert.equal(await result, 'a');
  await sleep(5);
  assert.deepEqual(statuses.at(-1), { busy: false, error: '' });
});

test('sends nothing more once stopped', async () => {
  const seen: string[][] = [];
  const batcher = createBatcher(upper(seen), quick);
  batcher.translate('a');
  batcher.stop();
  await sleep(20);
  assert.equal(seen.length, 0);
});
