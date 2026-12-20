// CLI tests: run the CLI source in a child process, as a user would.
// `gas-sim run` loads @gas-sim/core from its build, so build first
// (the root `npm test` does this through its pretest script).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { version } from '../package.json';

// Resolved here so the child process finds tsx from any working directory.
const TSX = pathToFileURL(require.resolve('tsx')).href;
const CLI = path.join(__dirname, 'cli.ts');

function runCli(args: string[], cwd?: string) {
  return spawnSync(process.execPath, ['--import', TSX, CLI, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, FORCE_COLOR: '0' },
  });
}

function makePlainProject(code: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gas-sim-cli-'));
  fs.mkdirSync(path.join(dir, 'files'));
  fs.writeFileSync(
    path.join(dir, 'gas.config.js'),
    'module.exports = { files: "./files", entry: null, services: [] };\n',
  );
  fs.writeFileSync(path.join(dir, 'files', 'Code.js'), code);
  return dir;
}

test('--version prints the package version', () => {
  const result = runCli(['--version']);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), version);
});

test('--version does not depend on the npm_package_version of the caller', () => {
  const result = spawnSync(process.execPath, ['--import', TSX, CLI, '--version'], {
    encoding: 'utf8',
    env: { ...process.env, npm_package_version: '9.9.9' },
  });
  assert.equal(result.stdout.trim(), version);
});

test('run executes a global function and prints its logs and return value', () => {
  const dir = makePlainProject(
    'function main() { Logger.log("hello from test"); return 1 + 2; }\n',
  );
  try {
    const result = runCli(['run', 'main', '--dir', dir]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /hello from test/);
    assert.match(result.stdout, /Return value: 3/);
    assert.match(result.stdout, /Completed/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('run exits with status 1 when the function does not exist', () => {
  const dir = makePlainProject('function main() {}\n');
  try {
    const result = runCli(['run', 'missing', '--dir', dir]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Error/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('run shows an error in user code like the GAS execution log', () => {
  const dir = makePlainProject(
    'function main() {\n  range.setValue("x");\n}\n',
  );
  try {
    const result = runCli(['run', 'main', '--dir', dir]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /✗ ReferenceError: range is not defined\n {4}main @ Code\.js:2\n/);
    assert.doesNotMatch(result.stderr, /node_modules|dist\/index\.js/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('auth without a client secret reports missing setup, not a failed sign-in', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'gas-sim-home-'));
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'gas-sim-cli-'));
  const result = spawnSync(process.execPath, ['--import', TSX, CLI, 'auth'], {
    cwd: project,
    encoding: 'utf8',
    env: { ...process.env, FORCE_COLOR: '0', HOME: home, USERPROFILE: home },
  });

  assert.equal(result.status, 1);
  assert.match(result.stderr, /✗ OAuth client file not found\./);
  assert.doesNotMatch(result.stderr, /Authentication failed/);
  assert.doesNotMatch(result.stdout, /Client secret:/);
  assert.doesNotMatch(result.stdout, /Credentials will be saved to/);
});
