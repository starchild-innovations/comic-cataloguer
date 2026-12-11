import test from 'node:test';
import assert from 'node:assert';
import { normalizeSettings, pricingModeParam } from '../renderer/components/settings.js';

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
