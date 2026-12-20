import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatError, userFrames } from './formatError';

const STACK = [
  'ReferenceError: range is not defined',
  '    at helper (lib/Util.js:7:3)',
  '    at main (Code.js:2:10)',
  '    at Array.map (<anonymous>)',
  '    at Code.js:12:1',
  '    at runInVm (/app/node_modules/@gas-sim/core/dist/index.js:1760:23)',
  '    at new Promise (node:internal/promise:1:1)',
].join('\n');

test('userFrames keeps only frames from user scripts', () => {
  assert.deepEqual(userFrames(STACK), [
    { functionName: 'helper', file: 'lib/Util.js', line: 7 },
    { functionName: 'main', file: 'Code.js', line: 2 },
    { functionName: '(anonymous)', file: 'Code.js', line: 12 },
  ]);
});

test('formatError shows user errors like the GAS execution log', () => {
  const error = new ReferenceError('range is not defined');
  error.stack = STACK;
  assert.deepEqual(formatError(error), {
    title: 'ReferenceError: range is not defined',
    frames: [
      { functionName: 'helper', file: 'lib/Util.js', line: 7 },
      { functionName: 'main', file: 'Code.js', line: 2 },
      { functionName: '(anonymous)', file: 'Code.js', line: 12 },
    ],
    details: [],
  });
});

test('formatError keeps the full stack when no user frame is present', () => {
  const error = new Error('Function "x" not found');
  error.stack = 'Error: Function "x" not found\n    at runInVm (/app/dist/index.js:1:1)';
  assert.deepEqual(formatError(error), {
    title: 'Error: Function "x" not found',
    frames: [],
    details: ['at runInVm (/app/dist/index.js:1:1)'],
  });
});

test('formatError handles thrown non-Error values', () => {
  assert.deepEqual(formatError('boom'), { title: 'Error: boom', frames: [], details: [] });
});
