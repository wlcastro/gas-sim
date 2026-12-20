import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { PassThrough } from 'node:stream';

// Point HOME and GAS_SIM_HOME at empty folders: the developer's own
// credentials must not leak in. Tests that need another gas-sim home
// set GAS_SIM_HOME themselves; beforeEach puts the empty one back.
let auth: typeof import('./GoogleAuth');
let emptyHome: string;

before(async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'gas-sim-home-'));
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  emptyHome = fs.mkdtempSync(path.join(os.tmpdir(), 'gas-sim-empty-'));
  auth = await import('./GoogleAuth');
});

beforeEach(() => {
  process.env.GAS_SIM_HOME = emptyHome;
});

function projectWithClientSecret(content?: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gas-sim-auth-'));
  if (content !== undefined) {
    fs.mkdirSync(path.join(dir, '.gas-sim'));
    fs.writeFileSync(path.join(dir, '.gas-sim', 'client_secret.json'), content);
  }
  return dir;
}

test('findClientSecretPath returns null when no file exists', () => {
  assert.equal(auth.findClientSecretPath(projectWithClientSecret()), null);
});

test('loadClientSecret lists both locations and the setup steps when missing', () => {
  const dir = projectWithClientSecret();
  assert.throws(
    () => auth.loadClientSecret(dir),
    (error: Error) => {
      assert.equal(error.name, 'ClientSecretError');
      assert.match(error.message, /^OAuth client file not found\./);
      assert.ok(error.message.includes(path.join(dir, '.gas-sim', 'client_secret.json')));
      assert.match(error.message, /\(project, recommended\)/);
      assert.match(error.message, /\(global\)/);
      assert.match(error.message, /Enable the Google Sheets API/);
      assert.match(error.message, /test user/);
      return true;
    },
  );
});

test('loadClientSecret reports invalid JSON with the file path', () => {
  const dir = projectWithClientSecret('{ not json');
  assert.throws(
    () => auth.loadClientSecret(dir),
    (error: Error) => {
      assert.equal(error.name, 'ClientSecretError');
      assert.match(error.message, /not valid JSON/);
      assert.ok(error.message.includes(path.join(dir, '.gas-sim', 'client_secret.json')));
      return true;
    },
  );
});

test('loadClientSecret explains that a Web application client is the wrong type', () => {
  const dir = projectWithClientSecret(
    JSON.stringify({ web: { client_id: 'id', client_secret: 'secret' } }),
  );
  assert.throws(() => auth.loadClientSecret(dir), /"Web application" client[\s\S]*"Desktop app"/);
});

test('loadClientSecret recognizes a service account key', () => {
  const dir = projectWithClientSecret(
    JSON.stringify({ type: 'service_account', client_id: '123', private_key: 'x' }),
  );
  assert.throws(
    () => auth.loadClientSecret(dir),
    (error: Error) => {
      assert.equal(error.name, 'ClientSecretError');
      assert.match(error.message, /service account key, not an OAuth client/);
      assert.match(error.message, /"Desktop app"/);
      return true;
    },
  );
});

test('loadClientSecret rejects a file without client_id or client_secret', () => {
  const dir = projectWithClientSecret(JSON.stringify({ installed: { client_id: 'id' } }));
  assert.throws(() => auth.loadClientSecret(dir), /missing client_id or client_secret/);
});

test('loadClientSecret returns a valid Desktop app client', () => {
  const installed = { client_id: 'id', client_secret: 'secret', redirect_uris: ['http://localhost'] };
  const dir = projectWithClientSecret(JSON.stringify({ installed }));
  assert.deepEqual(auth.loadClientSecret(dir), { installed });
  assert.equal(auth.findClientSecretPath(dir), path.join(dir, '.gas-sim', 'client_secret.json'));
});

// ── Authorization code: browser redirect or pasted URL ──────────

const REDIRECT =
  'http://localhost:41087/?iss=https://accounts.google.com&code=4/0Abc-123_x&scope=https://www.googleapis.com/auth/spreadsheets';

test('extractAuthCode reads the code from the full redirect URL', () => {
  assert.equal(auth.extractAuthCode(`  ${REDIRECT}\n`), '4/0Abc-123_x');
});

test('extractAuthCode accepts the code alone, encoded or not', () => {
  assert.equal(auth.extractAuthCode('4/0Abc-123_x'), '4/0Abc-123_x');
  assert.equal(auth.extractAuthCode('4%2F0Abc-123_x'), '4/0Abc-123_x');
});

test('extractAuthCode reports a denied authorization', () => {
  assert.throws(
    () => auth.extractAuthCode('http://localhost:41087/?error=access_denied'),
    /Authorization denied: access_denied/,
  );
});

test('extractAuthCode rejects text that is not the redirect URL', () => {
  assert.throws(() => auth.extractAuthCode('http://localhost:41087/'), /no "code" parameter/);
  assert.throws(() => auth.extractAuthCode('hello world'), /not the redirect URL/);
});

async function listen(): Promise<{ server: http.Server; port: number }> {
  const server = http.createServer();
  await new Promise<void>((resolve) => server.listen(0, resolve));
  return { server, port: (server.address() as AddressInfo).port };
}

test('waitForAuthCode resolves with a pasted redirect URL and closes the server', async () => {
  const { server, port } = await listen();
  const input = new PassThrough();
  const pending = auth.waitForAuthCode(server, port, input);
  input.write('not it\n');
  input.write(`${REDIRECT}\n`);
  assert.equal(await pending, '4/0Abc-123_x');
  assert.equal(server.listening, false);
});

test('waitForAuthCode resolves with the browser redirect', async () => {
  const { server, port } = await listen();
  const pending = auth.waitForAuthCode(server, port, new PassThrough());
  const response = await fetch(`http://localhost:${port}/?code=4/0Browser`);
  assert.equal(response.status, 200);
  assert.equal(await pending, '4/0Browser');
});

test('waitForAuthCode rejects a pasted URL with an error', async () => {
  const { server, port } = await listen();
  const input = new PassThrough();
  const pending = auth.waitForAuthCode(server, port, input);
  input.write('http://localhost:1/?error=access_denied\n');
  await assert.rejects(pending, /Authorization denied: access_denied/);
});

// ── gas-sim home and token storage (ADR-004) ────────────────────

const TOKEN = {
  access_token: 'access',
  refresh_token: 'refresh',
  token_type: 'Bearer',
  expiry_date: Date.now() + 3_600_000,
  scope: 'https://www.googleapis.com/auth/spreadsheets',
};

function clientJson(clientId: string): string {
  return JSON.stringify({ installed: { client_id: clientId, client_secret: 'secret' } });
}

function newGasSimHome(): string {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'gas-sim-home-'));
  process.env.GAS_SIM_HOME = home;
  return home;
}

function writeToken(filePath: string, token: object = TOKEN): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(token));
}

test('getGasSimHome defaults to ~/.gas-sim and follows GAS_SIM_HOME on every call', () => {
  delete process.env.GAS_SIM_HOME;
  assert.equal(auth.getGasSimHome(), path.join(os.homedir(), '.gas-sim'));
  process.env.GAS_SIM_HOME = '   ';
  assert.equal(auth.getGasSimHome(), path.join(os.homedir(), '.gas-sim'));
  const home = newGasSimHome();
  assert.equal(auth.getGasSimHome(), home);
});

test('the global client secret is read from GAS_SIM_HOME', () => {
  const home = newGasSimHome();
  fs.writeFileSync(path.join(home, 'client_secret.json'), clientJson('global-id'));
  const dir = projectWithClientSecret();
  assert.equal(auth.findClientSecretPath(dir), path.join(home, 'client_secret.json'));
  assert.equal(auth.getClientSecretPath(), path.join(home, 'client_secret.json'));
  assert.equal(auth.loadClientSecret(dir).installed.client_id, 'global-id');
});

test('getCredentialsPath names one token file per OAuth client', () => {
  const home = newGasSimHome();
  fs.writeFileSync(path.join(home, 'client_secret.json'), clientJson('global.apps'));
  const dir = projectWithClientSecret(clientJson('123-abc.apps.googleusercontent.com'));
  assert.equal(
    auth.getCredentialsPath(dir),
    path.join(home, 'credentials', '123-abc.apps.googleusercontent.com.json'),
  );
  assert.equal(auth.getCredentialsPath(), path.join(home, 'credentials', 'global.apps.json'));
});

test('getCredentialsPath keeps the client_id to safe file name characters', () => {
  const home = newGasSimHome();
  const dir = projectWithClientSecret(clientJson('../evil/id:1'));
  assert.equal(auth.getCredentialsPath(dir), path.join(home, 'credentials', '.._evil_id_1.json'));
});

test('getCredentialsPath falls back to the legacy path without a client secret', () => {
  const home = newGasSimHome();
  assert.equal(auth.getCredentialsPath(projectWithClientSecret()), path.join(home, 'credentials.json'));
  assert.equal(auth.isAuthenticated(projectWithClientSecret()), false);
  assert.equal(auth.findCredentialsPath(), null);
});

test('isAuthenticated finds the token of the client in use only', () => {
  newGasSimHome();
  const projectA = projectWithClientSecret(clientJson('client-a'));
  const projectB = projectWithClientSecret(clientJson('client-b'));
  assert.equal(auth.isAuthenticated(projectA), false);

  writeToken(auth.getCredentialsPath(projectA));
  assert.equal(auth.isAuthenticated(projectA), true);
  assert.equal(auth.isAuthenticated(projectB), false);
  assert.equal(auth.findCredentialsPath(projectA), auth.getCredentialsPath(projectA));
  assert.equal(auth.findCredentialsPath(projectB), null);
});

test('a token inside the project folder is never used', () => {
  newGasSimHome();
  const dir = projectWithClientSecret(clientJson('client-a'));
  writeToken(path.join(dir, '.gas-sim', 'credentials.json'));
  writeToken(path.join(dir, '.gas-sim', 'credentials', 'client-a.json'));
  assert.equal(auth.isAuthenticated(dir), false);
});

test('the legacy credentials.json is read until the client has its own file', () => {
  const home = newGasSimHome();
  const legacy = path.join(home, 'credentials.json');
  const dir = projectWithClientSecret(clientJson('client-a'));
  writeToken(legacy);
  assert.equal(auth.isAuthenticated(dir), true);
  assert.equal(auth.findCredentialsPath(dir), legacy);

  writeToken(auth.getCredentialsPath(dir));
  assert.equal(auth.findCredentialsPath(dir), auth.getCredentialsPath(dir));
});

test('saveCredentials writes the client file with mode 0600 in a 0700 folder', () => {
  const home = newGasSimHome();
  const dir = projectWithClientSecret(clientJson('client-a'));
  const legacy = path.join(home, 'credentials.json');
  writeToken(legacy, { ...TOKEN, access_token: 'legacy' });

  const config = auth.loadClientSecret(dir);
  const written = auth.saveCredentials(config, TOKEN);
  // Saving again keeps the mode even if the file had another one.
  if (process.platform !== 'win32') fs.chmodSync(written, 0o644);
  auth.saveCredentials(config, TOKEN);

  assert.equal(written, path.join(home, 'credentials', 'client-a.json'));
  assert.deepEqual(JSON.parse(fs.readFileSync(written, 'utf8')), TOKEN);
  assert.equal(JSON.parse(fs.readFileSync(legacy, 'utf8')).access_token, 'legacy');
  assert.deepEqual(fs.readdirSync(path.join(dir, '.gas-sim')), ['client_secret.json']);
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(written).mode & 0o777, 0o600);
    assert.equal(fs.statSync(path.dirname(written)).mode & 0o777, 0o700);
  }
});

test('getAuthClient names the paths and GAS_SIM_HOME when no token is saved', async () => {
  const home = newGasSimHome();
  const dir = projectWithClientSecret(clientJson('client-a'));
  await assert.rejects(auth.getAuthClient(dir), (error: Error) => {
    assert.match(error.message, /^Not authenticated\. Please run: npx gas-sim auth\n/);
    assert.ok(error.message.includes(`Client secret: ${path.join(dir, '.gas-sim', 'client_secret.json')}`));
    assert.ok(error.message.includes(`Token checked: ${path.join(home, 'credentials', 'client-a.json')}`));
    assert.match(error.message, /GAS_SIM_HOME/);
    return true;
  });
});

test('getAuthClient uses a saved token that has not expired', async () => {
  newGasSimHome();
  const dir = projectWithClientSecret(clientJson('client-a'));
  writeToken(auth.getCredentialsPath(dir));
  const client = await auth.getAuthClient(dir);
  assert.equal(client.credentials.access_token, 'access');
  assert.equal(client.credentials.refresh_token, 'refresh');
});

// ── Token refresh and persistence ───────────────────────────────

test('needsRefresh treats a missing, zero or invalid expiry as expired', () => {
  const now = 1_000_000_000;
  const token = { access_token: 'a', refresh_token: 'r' };
  assert.equal(auth.needsRefresh(token, now), true);
  assert.equal(auth.needsRefresh({ ...token, expiry_date: 0 }, now), true);
  assert.equal(auth.needsRefresh({ ...token, expiry_date: Number.NaN }, now), true);
  assert.equal(auth.needsRefresh({ ...token, expiry_date: '9999999999999' as unknown as number }, now), true);
  assert.equal(auth.needsRefresh({ ...token, expiry_date: now - 1 }, now), true);
  assert.equal(auth.needsRefresh({ ...token, expiry_date: now + 30_000 }, now), true, 'inside the 60s margin');
  assert.equal(auth.needsRefresh({ ...token, expiry_date: now + 600_000 }, now), false);
  assert.equal(auth.needsRefresh({ refresh_token: 'r', expiry_date: now + 600_000 }, now), true, 'no access token');
});

// Stand-in for Google's token endpoint: behaves like the real
// refreshAccessToken (emits 'tokens', keeps the refresh token).
async function withStubbedRefresh(run: (calls: { count: number }) => Promise<void>): Promise<void> {
  const { google } = await import('googleapis');
  const proto = google.auth.OAuth2.prototype as unknown as Record<string, unknown>;
  const original = proto.refreshAccessToken;
  const calls = { count: 0 };
  proto.refreshAccessToken = async function (this: InstanceType<typeof google.auth.OAuth2>) {
    calls.count++;
    const tokens = { access_token: 'refreshed', token_type: 'Bearer', expiry_date: Date.now() + 3_600_000 };
    this.emit('tokens', tokens);
    this.credentials = { ...tokens, refresh_token: this.credentials.refresh_token };
    return { credentials: this.credentials, res: null };
  };
  try {
    await run(calls);
  } finally {
    proto.refreshAccessToken = original;
  }
}

function readJson(filePath: string) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

test('getAuthClient refreshes a token without expiry_date and saves it for its client', async () => {
  const home = newGasSimHome();
  const dir = projectWithClientSecret(clientJson('client-a'));
  const legacy = path.join(home, 'credentials.json');
  const { expiry_date: _omit, ...withoutExpiry } = TOKEN;
  writeToken(legacy, withoutExpiry);
  const legacyBefore = fs.readFileSync(legacy, 'utf8');

  await withStubbedRefresh(async (calls) => {
    const client = await auth.getAuthClient(dir);
    assert.equal(calls.count, 1);
    assert.equal(client.credentials.access_token, 'refreshed');
  });

  const ownPath = auth.getCredentialsPath(dir);
  const saved = readJson(ownPath);
  assert.equal(saved.access_token, 'refreshed');
  assert.equal(saved.refresh_token, 'refresh', 'keeps the refresh token');
  assert.equal(saved.scope, TOKEN.scope, 'keeps the scope');
  assert.ok(saved.expiry_date > Date.now());
  assert.equal(fs.readFileSync(legacy, 'utf8'), legacyBefore, 'legacy file untouched');
  assert.deepEqual(fs.readdirSync(path.dirname(ownPath)), ['client-a.json'], 'no temporary file left');
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(ownPath).mode & 0o777, 0o600);
  }
});

test('getAuthClient does not refresh a token with time left', async () => {
  newGasSimHome();
  const dir = projectWithClientSecret(clientJson('client-a'));
  writeToken(auth.getCredentialsPath(dir));
  await withStubbedRefresh(async (calls) => {
    await auth.getAuthClient(dir);
    assert.equal(calls.count, 0);
  });
});

test('tokens refreshed later by googleapis are saved, keeping the refresh token', async () => {
  newGasSimHome();
  const dir = projectWithClientSecret(clientJson('client-a'));
  const ownPath = auth.getCredentialsPath(dir);
  writeToken(ownPath);
  const client = await auth.getAuthClient(dir);

  const expiry = Date.now() + 3_600_000;
  client.emit('tokens', { access_token: 'auto', expiry_date: expiry, refresh_token: null });
  let saved = readJson(ownPath);
  assert.equal(saved.access_token, 'auto');
  assert.equal(saved.expiry_date, expiry);
  assert.equal(saved.refresh_token, 'refresh');
  assert.equal(saved.token_type, 'Bearer');
  assert.equal(saved.scope, TOKEN.scope);

  client.emit('tokens', { access_token: 'again', refresh_token: 'rotated' });
  saved = readJson(ownPath);
  assert.equal(saved.access_token, 'again');
  assert.equal(saved.refresh_token, 'rotated');
  assert.equal(saved.expiry_date, expiry, 'keeps the last expiry when none is sent');
  assert.deepEqual(fs.readdirSync(path.dirname(ownPath)), ['client-a.json']);
});

test('a failed save warns and does not throw', async () => {
  newGasSimHome();
  const dir = projectWithClientSecret(clientJson('client-a'));
  const ownPath = auth.getCredentialsPath(dir);
  writeToken(ownPath);
  const client = await auth.getAuthClient(dir);

  // A folder where the token file should be makes the rename fail.
  fs.rmSync(ownPath);
  fs.mkdirSync(path.join(ownPath, 'blocker'), { recursive: true });

  const warnings: string[] = [];
  const originalWarn = console.warn;
  console.warn = (message: string) => warnings.push(message);
  try {
    assert.doesNotThrow(() => client.emit('tokens', { access_token: 'lost', expiry_date: Date.now() + 1000 }));
  } finally {
    console.warn = originalWarn;
  }
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /^\[gas-sim\] Could not save the refreshed token to /);
  assert.equal(client.credentials.access_token, 'access', 'the client is unaffected');
  assert.deepEqual(fs.readdirSync(path.dirname(ownPath)), ['client-a.json'], 'no temporary file left');
});
