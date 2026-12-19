// Guards the published package shape: every entry point that package.json
// declares must exist in the build. Runs after `npm run build` (the root
// `npm test` builds first); skipped when there is no build yet.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const built = fs.existsSync(path.join(root, 'dist'));

test('main, types and workers declared by package.json exist in dist', { skip: !built && 'no build' }, () => {
  for (const file of [pkg.main, pkg.types, 'dist/sync-bridge-worker.js', 'dist/worker-thread.js']) {
    assert.ok(fs.existsSync(path.join(root, file)), `${file} is missing from the build`);
  }
});
