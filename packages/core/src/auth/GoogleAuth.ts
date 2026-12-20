// ============================================================
// GoogleAuth — OAuth2 authentication for Google APIs
// ============================================================
// Handles:
//   - Loading client secrets with project-local priority:
//       1. <projectDir>/.gas-sim/client_secret.json  (local)
//       2. <gas-sim home>/client_secret.json          (global)
//   - Loading saved tokens from
//       <gas-sim home>/credentials/<client_id>.json
//     (one file per OAuth client), falling back to the legacy
//     <gas-sim home>/credentials.json until the next save
//   - OAuth2 authorization flow (opens browser)
//   - Token refresh: before use when the token is missing an expiry or
//     about to expire, and saving the refreshes googleapis does itself
//   - Saving tokens (mode 0600, directory 0700)
//
// The gas-sim home is $GAS_SIM_HOME when set, else ~/.gas-sim,
// read on every call (ADR-004). Tokens are never read from or
// written to the project folder, so they cannot end up in a
// commit. The client_secret.json can live in the project or in
// the gas-sim home.
// ============================================================

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import * as http from 'node:http';
import readline from 'node:readline';
import type { OAuth2Client } from 'googleapis-common';
import type { OAuthClientConfig, StoredCredentials } from '../types';

/**
 * The gas-sim home directory: $GAS_SIM_HOME when set and not
 * empty, else ~/.gas-sim. Read on every call, not when the module
 * loads, so a change to the environment takes effect.
 */
export function getGasSimHome(): string {
  const fromEnv = process.env.GAS_SIM_HOME?.trim();
  return fromEnv ? path.resolve(fromEnv) : path.join(os.homedir(), '.gas-sim');
}

function globalClientSecretPath(): string {
  return path.join(getGasSimHome(), 'client_secret.json');
}

/** Single token file used before ADR-004; read as a fallback only. */
function legacyCredentialsPath(): string {
  return path.join(getGasSimHome(), 'credentials.json');
}

function credentialsDir(): string {
  return path.join(getGasSimHome(), 'credentials');
}

/**
 * Token file of one OAuth client. The client_id is reduced to
 * [A-Za-z0-9._-] so it is always a plain file name.
 */
function tokenPathFor(clientId: string): string {
  const safeId = clientId.replace(/[^A-Za-z0-9._-]/g, '_');
  return path.join(credentialsDir(), `${safeId}.json`);
}

/** Hint added to "Not authenticated" messages. */
const GAS_SIM_HOME_HINT =
  'In a devcontainer or Docker, $HOME is often not kept between rebuilds: set\n' +
  'GAS_SIM_HOME to a folder on a persistent volume, outside the project.';

/** Scopes required for SpreadsheetApp */
const SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
];

/**
 * Ensure the gas-sim home and its credentials/ folder exist, the
 * latter readable by the owner only (no effect on Windows).
 */
function ensureCredentialsDir(): string {
  const dir = credentialsDir();
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  try {
    fs.chmodSync(dir, 0o700);
  } catch {
    // Not supported everywhere (e.g. some Windows file systems).
  }
  return dir;
}

/**
 * Resolve the path to client_secret.json.
 * Priority:
 *   1. <projectDir>/.gas-sim/client_secret.json  (project-local)
 *   2. <gas-sim home>/client_secret.json          (global fallback)
 *
 * @param projectDir - Optional project root. When provided, checks
 *                     the local .gas-sim/ folder first.
 * @returns The resolved path, or null if not found anywhere.
 */
function resolveClientSecretPath(projectDir?: string): string | null {
  if (projectDir) {
    const localPath = path.join(projectDir, '.gas-sim', 'client_secret.json');
    if (fs.existsSync(localPath)) {
      return localPath;
    }
  }
  const globalPath = globalClientSecretPath();
  if (fs.existsSync(globalPath)) {
    return globalPath;
  }
  return null;
}

/**
 * Error raised when the OAuth client file (client_secret.json) is
 * missing or unusable. It means setup is incomplete, not that the
 * Google sign-in failed, so callers can report it differently.
 * Matched by `name` so the check survives bundling.
 */
export class ClientSecretError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ClientSecretError';
  }
}

/**
 * Message shown when no client_secret.json exists in any location.
 */
function clientSecretNotFoundMessage(projectDir?: string): string {
  const globalPath = globalClientSecretPath();
  const locations = projectDir
    ? `  • ${path.join(projectDir, '.gas-sim', 'client_secret.json')}   (project, recommended)\n` +
      `  • ${globalPath}   (global)\n`
    : `  • ${globalPath}\n`;
  const target = projectDir ? 'the first path above' : 'the path above';

  return (
    `OAuth client file not found.\n\n` +
    `gas-sim looked in:\n` +
    locations +
    `\n` +
    `To create one (one-time setup):\n` +
    `  1. Open https://console.cloud.google.com/ and select or create a project\n` +
    `  2. Enable the Google Sheets API (APIs & Services → Library)\n` +
    `  3. Configure the OAuth consent screen and add your email as a test user\n` +
    `  4. Create credentials → OAuth client ID → type "Desktop app"\n` +
    `  5. Download the JSON and save it to ${target}\n\n` +
    `Then run: npx gas-sim auth`
  );
}

/**
 * Load and validate the OAuth client configuration.
 * Looks in project-local .gas-sim/ first, then the gas-sim home.
 *
 * @throws ClientSecretError when the file is missing, is not valid
 *         JSON, or is not a "Desktop app" OAuth client.
 */
export function loadClientSecret(projectDir?: string): OAuthClientConfig {
  const resolvedPath = resolveClientSecretPath(projectDir);

  if (!resolvedPath) {
    throw new ClientSecretError(clientSecretNotFoundMessage(projectDir));
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(resolvedPath, 'utf8'));
  } catch {
    throw new ClientSecretError(
      `OAuth client file is not valid JSON:\n  ${resolvedPath}\n\n` +
      `Download it again from https://console.cloud.google.com/apis/credentials\n` +
      `and replace the file.`
    );
  }

  const config = parsed as Partial<OAuthClientConfig> & { web?: unknown; type?: unknown };

  if (config.type === 'service_account') {
    throw new ClientSecretError(
      `This file is a service account key, not an OAuth client:\n  ${resolvedPath}\n\n` +
      `gas-sim signs in as you, so it needs an OAuth client. In\n` +
      `https://console.cloud.google.com/apis/credentials choose\n` +
      `Create credentials → OAuth client ID → type "Desktop app",\n` +
      `then download its JSON and replace the file.\n` +
      `Keep the service account key out of the project: it grants access on its own.`
    );
  }

  if (!config.installed && config.web) {
    throw new ClientSecretError(
      `OAuth client file is for a "Web application" client:\n  ${resolvedPath}\n\n` +
      `gas-sim needs a "Desktop app" client. In https://console.cloud.google.com/apis/credentials\n` +
      `choose Create credentials → OAuth client ID → type "Desktop app",\n` +
      `then download its JSON and replace the file.`
    );
  }

  if (!config.installed?.client_id || !config.installed?.client_secret) {
    throw new ClientSecretError(
      `OAuth client file is missing client_id or client_secret:\n  ${resolvedPath}\n\n` +
      `Download the JSON of a "Desktop app" OAuth client from\n` +
      `https://console.cloud.google.com/apis/credentials and replace the file.`
    );
  }

  return config as OAuthClientConfig;
}

function readCredentialsFile(filePath: string): StoredCredentials | null {
  if (!fs.existsSync(filePath)) {
    return null;
  }
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * Load the saved token of an OAuth client: its own file, else the
 * legacy single file. Never looks in the project folder.
 */
function loadSavedCredentials(
  config: OAuthClientConfig
): { credentials: StoredCredentials; path: string; legacy: boolean } | null {
  const ownPath = tokenPathFor(config.installed.client_id);
  if (fs.existsSync(ownPath)) {
    const credentials = readCredentialsFile(ownPath);
    return credentials ? { credentials, path: ownPath, legacy: false } : null;
  }
  const legacyPath = legacyCredentialsPath();
  const legacy = readCredentialsFile(legacyPath);
  return legacy ? { credentials: legacy, path: legacyPath, legacy: true } : null;
}

/**
 * Save the token of an OAuth client to its own file, readable by
 * the owner only (no effect on Windows). The legacy file is never
 * touched: it may belong to another client.
 *
 * The file is written atomically: to a temporary file in the same
 * folder, then renamed over the target, so a worker or another
 * process reading it never sees truncated JSON.
 *
 * @returns The path written.
 */
export function saveCredentials(
  config: OAuthClientConfig,
  credentials: StoredCredentials
): string {
  ensureCredentialsDir();
  const filePath = tokenPathFor(config.installed.client_id);
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`;
  try {
    fs.writeFileSync(tempPath, JSON.stringify(credentials, null, 2), { mode: 0o600 });
    try {
      // umask may have narrowed or widened writeFileSync's mode.
      fs.chmodSync(tempPath, 0o600);
    } catch {
      // Not supported everywhere (e.g. some Windows file systems).
    }
    fs.renameSync(tempPath, filePath);
  } catch (error) {
    fs.rmSync(tempPath, { force: true });
    throw error;
  }
  return filePath;
}

/** Refresh this long before the saved expiry, for clock skew. */
const EXPIRY_MARGIN_MS = 60_000;

/**
 * Whether a saved token must be refreshed before use: no access
 * token, no usable expiry_date (missing, 0 or not a number), or
 * less than EXPIRY_MARGIN_MS left.
 */
export function needsRefresh(credentials: Partial<StoredCredentials>, now = Date.now()): boolean {
  const expiry = credentials.expiry_date;
  if (!credentials.access_token) return true;
  if (typeof expiry !== 'number' || !Number.isFinite(expiry) || expiry <= 0) return true;
  return now >= expiry - EXPIRY_MARGIN_MS;
}

/**
 * Save every token the OAuth2 client gets from now on: the refresh
 * done here and the ones googleapis does on its own, for example
 * when a long execution outlives the access token. Fields missing
 * from a new token (refresh_token, scope) keep their saved value.
 * A failed save only warns: the token in memory still works.
 */
function persistTokenUpdates(
  oAuth2Client: OAuth2Client,
  config: OAuthClientConfig,
  saved: StoredCredentials
): void {
  let current = saved;
  oAuth2Client.on('tokens', (tokens) => {
    current = {
      access_token: tokens.access_token ?? current.access_token,
      refresh_token: tokens.refresh_token || current.refresh_token,
      token_type: tokens.token_type ?? current.token_type ?? 'Bearer',
      expiry_date: tokens.expiry_date ?? current.expiry_date,
      scope: current.scope ?? tokens.scope,
    };
    try {
      saveCredentials(config, current);
    } catch (error: unknown) {
      const reason = error instanceof Error ? error.message : String(error);
      console.warn(
        `[gas-sim] Could not save the refreshed token to ${tokenPathFor(config.installed.client_id)}: ` +
        `${reason}. This run goes on; the next one refreshes again.`
      );
    }
  });
}

function notAuthenticatedMessage(projectDir: string | undefined, config: OAuthClientConfig): string {
  return (
    `Not authenticated. Please run: npx gas-sim auth\n` +
    `  Client secret: ${resolveClientSecretPath(projectDir)}\n` +
    `  Token checked: ${tokenPathFor(config.installed.client_id)}\n` +
    GAS_SIM_HOME_HINT
  );
}

/**
 * Create an OAuth2 client with the loaded client configuration.
 */
async function createOAuth2Client(config: OAuthClientConfig): Promise<OAuth2Client> {
  const { google } = await import('googleapis');

  const {
    client_id,
    client_secret,
    redirect_uris = [],
  } = config.installed;

  const oAuth2Client = new google.auth.OAuth2(
    client_id,
    client_secret,
    redirect_uris[0] ?? 'http://localhost'
  );

  return oAuth2Client;
}

/**
 * Get an authenticated OAuth2 client.
 * Loads saved credentials if available, otherwise throws an error
 * prompting the user to run `gas-sim auth`.
 */
export async function getAuthClient(projectDir?: string): Promise<OAuth2Client> {
  const config = loadClientSecret(projectDir);
  const oAuth2Client = await createOAuth2Client(config);
  const saved = loadSavedCredentials(config);

  if (!saved) {
    throw new Error(notAuthenticatedMessage(projectDir, config));
  }
  const savedCredentials = saved.credentials;

  oAuth2Client.setCredentials({
    access_token: savedCredentials.access_token,
    refresh_token: savedCredentials.refresh_token,
    token_type: savedCredentials.token_type,
    expiry_date: savedCredentials.expiry_date,
  });

  // Registered before any refresh, so the one below is saved too.
  persistTokenUpdates(oAuth2Client, config, savedCredentials);

  if (needsRefresh(savedCredentials)) {
    try {
      // Emits 'tokens', which persistTokenUpdates saves.
      await oAuth2Client.refreshAccessToken();
    } catch (error: unknown) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(
        `Could not refresh the saved token (${reason}).\n` +
        `  Token:         ${saved.path}\n` +
        `  Client secret: ${resolveClientSecretPath(projectDir)}\n` +
        (saved.legacy
          ? `The token was saved before gas-sim kept one token per OAuth client,\n` +
            `and may belong to another client. `
          : '') +
        `Please run: npx gas-sim auth`,
        { cause: error }
      );
    }
  }

  return oAuth2Client;
}

/**
 * Perform the interactive OAuth2 authorization flow.
 * Opens the user's browser to the Google consent screen,
 * then starts a local HTTP server to receive the callback.
 *
 * @returns The authenticated OAuth2 client
 */
export async function authorize(projectDir?: string): Promise<OAuth2Client> {
  const { google } = await import('googleapis');
  const config = loadClientSecret(projectDir);
  const { client_id, client_secret } = config.installed;

  // Start local server on an ephemeral port FIRST so we know the port
  // before building the redirect URI. Desktop App OAuth clients only
  // allow "http://localhost" — Google accepts any port as long as the
  // redirect_uri is exactly "http://localhost:<port>" (no path).
  const { server, port } = await startLocalServer();

  const REDIRECT_URI = `http://localhost:${port}`;

  const oAuth2Client = new google.auth.OAuth2(
    client_id,
    client_secret,
    REDIRECT_URI
  );

  // Generate the authorization URL
  const authUrl = oAuth2Client.generateAuthUrl({
    access_type: 'offline',
    scope: SCOPES,
    prompt: 'consent', // Force consent to get refresh_token
  });

  console.log('\n🔐 Opening browser for Google authorization...\n');
  console.log(`If the browser doesn't open, visit this URL:\n${authUrl}\n`);
  console.log(
    `After you approve, Google sends your browser back to ${REDIRECT_URI}.\n` +
    `If it shows "This site can't be reached" (common in containers or over SSH),\n` +
    `copy the full URL from the address bar and paste it here:\n`
  );

  // Open browser
  try {
    const openModule = await import('open');
    await openModule.default(authUrl);
  } catch {
    // open may fail in headless environments — URL was already printed
  }

  // Wait for the browser callback or a pasted redirect URL
  const code = await waitForAuthCode(server, port);

  // Exchange code for tokens
  const { tokens } = await oAuth2Client.getToken(code);
  oAuth2Client.setCredentials(tokens);

  // Save credentials
  const credentials: StoredCredentials = {
    access_token: tokens.access_token!,
    refresh_token: tokens.refresh_token!,
    token_type: tokens.token_type ?? 'Bearer',
    expiry_date: tokens.expiry_date!,
    scope: SCOPES.join(' '),
  };
  const savedPath = saveCredentials(config, credentials);

  console.log(`✅ Authentication successful! Credentials saved to ${savedPath}\n`);

  return oAuth2Client;
}

/**
 * Start a local HTTP server on an ephemeral port.
 * Returns the server instance and the assigned port.
 */
function startLocalServer(): Promise<{ server: http.Server; port: number }> {
  return new Promise((resolve, reject) => {
    const server = http.createServer();
    // Port 0 = let the OS assign a free port
    server.listen(0, () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        server.close();
        reject(new Error('Failed to start local auth server'));
        return;
      }
      resolve({ server, port: addr.port });
    });
    server.on('error', reject);
  });
}

/**
 * Extract the authorization code from what the user pasted: the full
 * redirect URL from the browser's address bar, or the code alone.
 *
 * @throws Error when Google reported an error or no code is present.
 */
export function extractAuthCode(input: string): string {
  const text = input.trim();

  if (/^https?:\/\//i.test(text)) {
    const params = new URL(text).searchParams;
    const error = params.get('error');
    if (error) {
      throw new Error(`Authorization denied: ${error}`);
    }
    const code = params.get('code');
    if (!code) {
      throw new Error('The pasted URL has no "code" parameter.');
    }
    return code;
  }

  if (/^[^\s?&=]{10,}$/.test(text)) {
    return decodeURIComponent(text);
  }

  throw new Error('That is not the redirect URL.');
}

/**
 * Wait for the authorization code from whichever comes first:
 *   - Google's redirect to http://localhost:<port>?code=... (root
 *     path, no /oauth2callback), received by the local server; or
 *   - the redirect URL pasted into the terminal, for when the browser
 *     cannot reach the server (devcontainers, SSH, Codespaces).
 * Gives up after 5 minutes. Cleans up the server, the timer and the
 * input reader once settled, so the process can exit.
 */
export function waitForAuthCode(
  server: http.Server,
  port: number,
  input: NodeJS.ReadableStream = process.stdin
): Promise<string> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const rl = readline.createInterface({ input, terminal: false });

    const timer = setTimeout(() => {
      finish(new Error('Authorization timed out (5 minutes)'));
    }, 5 * 60 * 1000);

    function finish(error: Error | null, code?: string): void {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      server.close();
      rl.close();
      if (error) reject(error);
      else resolve(code!);
    }

    server.on('request', (req: http.IncomingMessage, res: http.ServerResponse) => {
      const reqUrl = new URL(req.url!, `http://localhost:${port}`);
      const code = reqUrl.searchParams.get('code');
      const error = reqUrl.searchParams.get('error');

      if (error) {
        res.writeHead(400, { 'Content-Type': 'text/html' });
        res.end('<h1>Authorization failed</h1><p>You can close this tab.</p>');
        finish(new Error(`Authorization denied: ${error}`));
        return;
      }

      if (code) {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(
          '<h1>&#10003; Authorization successful!</h1>' +
          '<p>You can close this tab and return to the terminal.</p>'
        );
        finish(null, code);
        return;
      }

      // Ignore requests without code (e.g. favicon)
      res.writeHead(204);
      res.end();
    });

    rl.on('line', (line: string) => {
      if (settled || line.trim() === '') return;
      try {
        finish(null, extractAuthCode(line));
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        if (message.startsWith('Authorization denied')) {
          finish(error as Error);
          return;
        }
        console.log(`${message} Paste the full URL from the browser's address bar:`);
      }
    });
  });
}

function tryLoadClientSecret(projectDir?: string): OAuthClientConfig | null {
  try {
    return loadClientSecret(projectDir);
  } catch {
    return null;
  }
}

/**
 * Check if a saved token exists for the OAuth client in use
 * (project-local client secret first, then the global one).
 * False when the client secret cannot be loaded. Does not check
 * whether the token is still valid.
 */
export function isAuthenticated(projectDir?: string): boolean {
  const config = tryLoadClientSecret(projectDir);
  return config !== null && loadSavedCredentials(config) !== null;
}

/**
 * Get the path where the token of the OAuth client in use is
 * saved: <gas-sim home>/credentials/<client_id>.json. When the
 * client secret cannot be loaded, returns the legacy
 * <gas-sim home>/credentials.json, so messages still show a path.
 * Does not tell whether the file exists: use findCredentialsPath.
 */
export function getCredentialsPath(projectDir?: string): string {
  const config = tryLoadClientSecret(projectDir);
  return config ? tokenPathFor(config.installed.client_id) : legacyCredentialsPath();
}

/**
 * Get the path of the saved token that would be used: the OAuth
 * client's own file, else the legacy file. Returns null when the
 * client secret cannot be loaded or no token is saved.
 */
export function findCredentialsPath(projectDir?: string): string | null {
  const config = tryLoadClientSecret(projectDir);
  return config ? loadSavedCredentials(config)?.path ?? null : null;
}

/**
 * Get the path of the client secret file that exists, checking
 * project-local first, then global. Returns null if neither exists.
 */
export function findClientSecretPath(projectDir?: string): string | null {
  return resolveClientSecretPath(projectDir);
}

/**
 * Get the resolved path to the client secret file.
 * Checks project-local first, then global.
 * Returns the global path as default hint if neither exists, so it
 * does not tell whether the file exists: use findClientSecretPath.
 */
export function getClientSecretPath(projectDir?: string): string {
  return resolveClientSecretPath(projectDir) ?? globalClientSecretPath();
}
