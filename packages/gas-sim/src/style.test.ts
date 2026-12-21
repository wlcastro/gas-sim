import { test } from 'node:test';
import assert from 'node:assert/strict';
import { painter } from './style';

test('painter: styles only when enabled', () => {
  assert.equal(painter('red', true)('x'), '\x1b[31mx\x1b[39m');
  assert.equal(painter('red', false)('x'), 'x');
});

test('painter: combines formats and supports the GAS warning orange', () => {
  assert.equal(painter(['underline', 'blueBright'], true)('x'), '\x1b[4m\x1b[94mx\x1b[39m\x1b[24m');
  assert.equal(painter('orange', true)('x'), '\x1b[38;5;208mx\x1b[39m');
  assert.equal(painter('orange', false)('x'), 'x');
});
