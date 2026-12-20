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
    assert.match(result.stdout, /\d\d:\d\d:\d\d {2}Error {4}/);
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
    assert.match(
      result.stdout,
      /Error {4}ReferenceError: range is not defined\n {19}main @ Code\.js:2\n/,
    );
    assert.doesNotMatch(result.stdout, /node_modules|dist\/index\.js/);
    assert.doesNotMatch(result.stdout, /Execution completed/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('run keeps the logs written before an error, with their levels', () => {
  const dir = makePlainProject(
    'function main() {\n  Logger.log("one");\n  console.warn("two");\n  missing();\n}\n',
  );
  try {
    const result = runCli(['run', 'main', '--dir', dir]);
    assert.equal(result.status, 1);
    assert.match(
      result.stdout,
      /Notice {3}Execution started\n.*Info {5}one\n.*Warning {2}two\n.*Error {4}ReferenceError/,
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('run uses plain off a terminal and --log-style overrides it', () => {
  const dir = makePlainProject('function main() { Logger.log("hi"); }\n');
  try {
    const plain = runCli(['run', 'main', '--dir', dir]);
    assert.equal(plain.status, 0, plain.stderr);
    assert.match(plain.stdout, /Info {5}hi\n.*Notice {3}Execution completed/);
    assert.doesNotMatch(plain.stdout, /[┌│└]/);

    const box = runCli(['run', 'main', '--dir', dir, '--log-style', 'box']);
    assert.equal(box.status, 0, box.stderr);
    assert.match(box.stdout, /┌─+┐/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('run rejects an unknown log style', () => {
  const dir = makePlainProject('function main() {}\n');
  try {
    const result = runCli(['run', 'main', '--dir', dir, '--log-style', 'fancy']);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Use one of: box, lines, bar, rail, plain/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('build writes .gs files and appsscript.json to dist', () => {
  const dir = makePlainProject('function main() {}\n');
  try {
    const result = runCli(['build', '--dir', dir]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Built 1 file\(s\)/);
    assert.match(result.stderr, /no timeZone/);
    assert.equal(fs.readFileSync(path.join(dir, 'dist', 'Code.gs'), 'utf8'), 'function main() {}\n');
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'dist', 'appsscript.json'), 'utf8'));
    assert.equal(manifest.runtimeVersion, 'V8');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('build exits with status 1 when a library has no scriptId', () => {
  const dir = makePlainProject('function main() {}\n');
  try {
    fs.writeFileSync(
      path.join(dir, 'gas.config.js'),
      'module.exports = { services: [], libraries: { Utils: "./utils" } };\n',
    );
    const result = runCli(['build', '--dir', dir]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Library "Utils" has no scriptId/);
    assert.equal(fs.existsSync(path.join(dir, 'dist')), false);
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
    env: { ...process.env, FORCE_COLOR: '0', HOME: home, USERPROFILE: home, GAS_SIM_HOME: home },
  });

  assert.equal(result.status, 1);
  assert.match(result.stderr, /✗ OAuth client file not found\./);
  assert.doesNotMatch(result.stderr, /Authentication failed/);
  assert.doesNotMatch(result.stdout, /Client secret:/);
  assert.doesNotMatch(result.stdout, /Credentials will be saved to/);
});

function runAuthStatus(project: string, home: string) {
  return spawnSync(process.execPath, ['--import', TSX, CLI, 'auth', '--status'], {
    cwd: project,
    encoding: 'utf8',
    env: { ...process.env, FORCE_COLOR: '0', GAS_SIM_HOME: home },
  });
}

function projectWithClient(clientId: string): string {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'gas-sim-cli-'));
  fs.mkdirSync(path.join(project, '.gas-sim'));
  fs.writeFileSync(
    path.join(project, '.gas-sim', 'client_secret.json'),
    JSON.stringify({ installed: { client_id: clientId, client_secret: 'secret' } }),
  );
  return project;
}

test('auth --status names the client secret, the token path and GAS_SIM_HOME', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'gas-sim-home-'));
  const project = projectWithClient('client-a');
  // A token in the project is ignored on purpose (ADR-004).
  fs.writeFileSync(path.join(project, '.gas-sim', 'credentials.json'), '{}');

  const result = runAuthStatus(project, home);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /✗ Not authenticated/);
  assert.ok(result.stdout.includes(`Client secret: ${path.join(project, '.gas-sim', 'client_secret.json')}`));
  assert.ok(result.stdout.includes(`Token checked: ${path.join(home, 'credentials', 'client-a.json')}`));
  assert.match(result.stdout, /GAS_SIM_HOME/);
});

test('auth --status finds the token saved for the project\'s client', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'gas-sim-home-'));
  const project = projectWithClient('client-a');
  const tokenPath = path.join(home, 'credentials', 'client-a.json');
  fs.mkdirSync(path.dirname(tokenPath));
  fs.writeFileSync(tokenPath, JSON.stringify({ access_token: 'a', refresh_token: 'r' }));

  const result = runAuthStatus(project, home);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /✓ Authenticated/);
  assert.ok(result.stdout.includes(`Token:         ${tokenPath}`));
});

test('auth --status reports a missing client secret', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'gas-sim-home-'));
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'gas-sim-cli-'));
  const result = runAuthStatus(project, home);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /✗ Not authenticated/);
  assert.match(result.stdout, /OAuth client file not found/);
});
