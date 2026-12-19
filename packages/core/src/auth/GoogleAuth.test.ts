import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// GoogleAuth resolves ~/.gas-sim when it loads, so point HOME at an
// empty folder first: the developer's own credentials must not leak in.
let auth: typeof import('./GoogleAuth');

before(async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'gas-sim-home-'));
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  auth = await import('./GoogleAuth');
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
