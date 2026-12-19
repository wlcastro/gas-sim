// Scaffolding tests: run the generator source in a temporary directory.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Resolved here so the child process finds tsx from any working directory.
const TSX = pathToFileURL(require.resolve('tsx')).href;
const SCRIPT = path.join(__dirname, 'index.ts');

function scaffold(args: string[], cwd: string) {
  return spawnSync(process.execPath, ['--import', TSX, SCRIPT, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, FORCE_COLOR: '0' },
  });
}

function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'create-gas-script-'));
}

test('creates the project files', () => {
  const cwd = tempDir();
  try {
    const result = scaffold(['my-project'], cwd);
    assert.equal(result.status, 0, result.stderr);

    const project = path.join(cwd, 'my-project');
    for (const file of ['package.json', 'gas.config.js', 'files/Code.js', '.gitignore']) {
      assert.ok(fs.existsSync(path.join(project, file)), `${file} was not created`);
    }

    const pkg = JSON.parse(fs.readFileSync(path.join(project, 'package.json'), 'utf8'));
    assert.equal(pkg.name, 'my-project');
    assert.equal(pkg.private, true);
    assert.ok(pkg.dependencies['gas-sim']);

    const gitignore = fs.readFileSync(path.join(project, '.gitignore'), 'utf8');
    assert.match(gitignore, /^\.gas-sim\/$/m, 'credentials folder must be ignored');
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
});

test('generates a gas.config.js that loads', () => {
  const cwd = tempDir();
  try {
    scaffold(['cfg'], cwd);
    const config = require(path.join(cwd, 'cfg', 'gas.config.js'));
    assert.equal(config.files, './files');
    assert.deepEqual(config.services, ['SpreadsheetApp']);
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
});

test('fails without a project name', () => {
  const cwd = tempDir();
  try {
    const result = scaffold([], cwd);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Usage/);
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
});

test('refuses to overwrite an existing directory', () => {
  const cwd = tempDir();
  try {
    fs.mkdirSync(path.join(cwd, 'taken'));
    fs.writeFileSync(path.join(cwd, 'taken', 'keep.txt'), 'keep');
    const result = scaffold(['taken'], cwd);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /already exists/);
    assert.equal(fs.readFileSync(path.join(cwd, 'taken', 'keep.txt'), 'utf8'), 'keep');
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
});
