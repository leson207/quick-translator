import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadSettings, rememberChoice } from '../src/core/settings.js';
import { placeCard } from '../src/ui/position.js';

const size = { width: 380, height: 200 };
const viewport = { width: 1000, height: 700 };

test('card goes below the selection, or above when there is no room', () => {
  assert.deepEqual(placeCard({ left: 100, top: 80, bottom: 100 }, size, viewport), { x: 100, y: 108 });
  assert.deepEqual(placeCard({ left: 100, top: 600, bottom: 620 }, size, viewport), { x: 100, y: 392 });
});

test('card stays inside the viewport', () => {
  assert.deepEqual(placeCard({ left: 950, top: -500, bottom: 2000 }, size, viewport), { x: 612, y: 8 });
});

test('without a selection rectangle the card goes top right', () => {
  assert.deepEqual(placeCard(null, size, viewport), { x: 596, y: 64 });
});

test('a language picked in version 1 is kept', async () => {
  const storage = { get: async () => ({ tl: 'ja' }) };
  assert.deepEqual(await loadSettings(storage), { target: 'ja', alternate: 'en' });
});

test('a manual choice updates the matching setting', () => {
  const settings = { target: 'vi', alternate: 'en' };
  assert.deepEqual(rememberChoice(settings, 'ja', 'en'), { target: 'ja' });
  assert.deepEqual(rememberChoice(settings, 'fr', 'vi'), { alternate: 'fr' });
  assert.deepEqual(rememberChoice(settings, 'en', 'en'), {});
});

test('picking the second language as the target swaps the two', () => {
  assert.deepEqual(rememberChoice({ target: 'vi', alternate: 'en' }, 'en', 'fr'), { target: 'en', alternate: 'vi' });
});

test('settings saved with the same language twice are repaired', async () => {
  const load = (saved: Record<string, unknown>) => loadSettings({ get: async () => saved });
  assert.deepEqual(await load({ target: 'en', alternate: 'en' }), { target: 'en', alternate: 'vi' });
  assert.deepEqual(await load({ target: 'ja', alternate: 'ja' }), { target: 'ja', alternate: 'en' });
  assert.deepEqual(await load({ tl: 'en' }), { target: 'en', alternate: 'vi' });
});
