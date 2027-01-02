import test from 'node:test';
import assert from 'node:assert';
import { normalizeSettings, pricingModeParam, numberSetting } from '../renderer/components/settings.js';

test('an emptied number in Settings keeps its value, and is not stored as the lowest one', () => {
  assert.strictEqual(numberSetting('', 7, 1, 10), 7);      // used to become condition 1
  assert.strictEqual(numberSetting('  ', 60, 10, 200), 60);
  assert.strictEqual(numberSetting('abc', 7, 1, 10), 7);
  assert.strictEqual(numberSetting('8.5', 7, 1, 10), 8.5);
  assert.strictEqual(numberSetting('0', 7, 1, 10), 1);
  assert.strictEqual(numberSetting('500', 60, 10, 200), 200);
});

test("a new install uses the app's pricing setting (PRICE_HEURISTIC)", () => {
  const s = normalizeSettings({});
  assert.strictEqual(s.pricingMode, '');
  assert.strictEqual(pricingModeParam(s), undefined);   // the request leaves mode out
});

test("an old saved 'balanced' was the old default, not a choice", () => {
  // Earlier versions saved pricingMode: 'balanced' with any settings change (even the theme).
  const s = normalizeSettings({ theme: 'light', pricingMode: 'balanced' });
  assert.strictEqual(s.pricingMode, '');
  assert.strictEqual(s.theme, 'light');
  assert.strictEqual(pricingModeParam(s), undefined);
});

test('a mode the user picked is sent', () => {
  assert.strictEqual(pricingModeParam(normalizeSettings({ pricingMode: 'aggressive' })), 'aggressive');
  assert.strictEqual(pricingModeParam(normalizeSettings({ pricingMode: 'conservative' })), 'conservative');
  assert.strictEqual(pricingModeParam(normalizeSettings({ pricingMode: 'balanced', pricingModeChosen: true })), 'balanced');
  assert.strictEqual(pricingModeParam(normalizeSettings({ pricingMode: 'wild' })), undefined);
});
