import assert from 'node:assert/strict';
import { test } from 'node:test';

import { startRow } from '../src/listMemory.ts';

test('a list reopens at the row that was on screen', () => {
  assert.equal(startRow(0, 10, 100, 20), undefined);
  assert.equal(startRow(50, 10, 100, 20), undefined);
  assert.equal(startRow(1010, 10, 100, 20), 10);
});

test('a list that got shorter never starts past its end', () => {
  assert.equal(startRow(99_999, 10, 100, 5), 4);
  assert.equal(startRow(500, 10, 100, 0), undefined);
  assert.equal(startRow(500, 10, 0, 5), undefined);
});
