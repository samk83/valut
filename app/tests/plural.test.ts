import assert from 'node:assert/strict';
import { test } from 'node:test';

import { pluralCategory, pluralForm } from '../src/i18n/plural.ts';

test('Arabic uses its own form for 1, 2, 3-10, 11-99 and the rest', () => {
  const at = (n: number) => pluralCategory(n, 'ar');
  assert.deepEqual([0, 1, 2, 3, 10, 11, 99, 100, 101, 102, 103, 111, 200].map(at), ['other', 'one', 'two', 'few', 'few', 'many', 'many', 'other', 'other', 'other', 'few', 'many', 'other']);
});

test('French counts 0 and 1 as singular; Italian and Dutch only 1', () => {
  assert.equal(pluralCategory(0, 'fr'), 'one');
  assert.equal(pluralCategory(1, 'fr'), 'one');
  assert.equal(pluralCategory(2, 'fr'), 'other');
  for (const l of ['it', 'nl', 'en']) assert.deepEqual([0, 1, 2].map((n) => pluralCategory(n, l)), ['other', 'one', 'other']);
});

test('Russian rules are unchanged', () => {
  assert.deepEqual([1, 2, 5, 11, 12, 21, 22, 25].map((n) => pluralCategory(n, 'ru')), ['one', 'few', 'many', 'many', 'many', 'one', 'few', 'many']);
});

test('a missing form falls back to one the pack has', () => {
  assert.equal(pluralForm({ one: 'a', other: 'z' }, 'two'), 'z');
  assert.equal(pluralForm({ many: 'm', other: 'z' }, 'few'), 'm');
  assert.equal(pluralForm({ one: 'a', two: 'b', other: 'z' }, 'two'), 'b');
});
