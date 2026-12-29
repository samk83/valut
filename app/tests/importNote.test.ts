import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseImportNote } from '../src/importNoteRule.ts';

test('an import that stopped early is remembered', () => {
  assert.deepEqual(parseImportNote('{"total":50,"done":12}'), { total: 50, done: 12 });
  assert.deepEqual(parseImportNote('{"total":3,"done":0}'), { total: 3, done: 0 });
});

test('a finished import, no note, or a broken note shows nothing', () => {
  for (const s of [null, '', 'x', 'null', '[]', '{"total":5,"done":5}', '{"total":5,"done":-1}', '{"total":"5","done":1}', '{"done":1}']) assert.equal(parseImportNote(s), null, String(s));
});
