
import test from 'node:test';
import assert from 'node:assert';
import { heuristicAdjust } from '../server/lib/pricing.js';

test('heuristicAdjust increases with condition', () => {
  const low = heuristicAdjust(10, 5, {}, 'balanced').suggested;
  const high = heuristicAdjust(10, 10, {}, 'balanced').suggested;
  assert.ok(high > low);
});

test('popular publisher bump', () => {
  const a = heuristicAdjust(20, 7, { publisher: 'Indie' }, 'balanced').suggested;
  const b = heuristicAdjust(20, 7, { publisher: 'Marvel' }, 'balanced').suggested;
  assert.ok(b > a);
});
