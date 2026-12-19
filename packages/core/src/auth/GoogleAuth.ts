// ============================================================
// GoogleAuth — OAuth2 authentication for Google APIs
// ============================================================
// Handles:
//   - Loading client secrets with project-local priority:
//       1. <projectDir>/.gas-sim/client_secret.json  (local)
//       2. ~/.gas-sim/client_secret.json              (global)
//   - Loading saved credentials from ~/.gas-sim/credentials.json
//   - OAuth2 authorization flow (opens browser)
//   - Token refresh
//   - Saving credentials
//
// Credentials (tokens) are always stored in ~/.gas-sim/ to
// prevent accidental commits. The client_secret.json can live
// either in the project or globally.
// ============================================================

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import * as http from 'node:http';
import readline from 'node:readline';
import type { OAuth2Client } from 'googleapis-common';
import type { OAuthClientConfig, StoredCredentials } from '../types';

/** Global directory for gas-sim credentials */
const GLOBAL_GAS_SIM_DIR = path.join(os.homedir(), '.gas-sim');
const CREDENTIALS_PATH = path.join(GLOBAL_GAS_SIM_DIR, 'credentials.json');
const GLOBAL_CLIENT_SECRET_PATH = path.join(GLOBAL_GAS_SIM_DIR, 'client_secret.json');

/** Scopes required for SpreadsheetApp */
const SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
];

/**
 * Ensure the global ~/.gas-sim directory exists.
 */
function ensureConfigDir(): void {
  if (!fs.existsSync(GLOBAL_GAS_SIM_DIR)) {
    fs.mkdirSync(GLOBAL_GAS_SIM_DIR, { recursive: true });
  }
}

/**
 * Resolve the path to client_secret.json.
 * Priority:
 *   1. <projectDir>/.gas-sim/client_secret.json  (project-local)
 *   2. ~/.gas-sim/client_secret.json              (global fallback)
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
  if (fs.existsSync(GLOBAL_CLIENT_SECRET_PATH)) {
    return GLOBAL_CLIENT_SECRET_PATH;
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
  const locations = projectDir
    ? `  • ${path.join(projectDir, '.gas-sim', 'client_secret.json')}   (project, recommended)\n` +
      `  • ${GLOBAL_CLIENT_SECRET_PATH}   (global)\n`
    : `  • ${GLOBAL_CLIENT_SECRET_PATH}\n`;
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
 * Looks in project-local .gas-sim/ first, then ~/.gas-sim/.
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

/**
 * Load saved credentials if they exist.
 */
function loadSavedCredentials(): StoredCredentials | null {
  if (!fs.existsSync(CREDENTIALS_PATH)) {
    return null;
  }

  try {
    const content = fs.readFileSync(CREDENTIALS_PATH, 'utf8');
    return JSON.parse(content);
  } catch {
    return null;
  }
}

/**
 * Save credentials to disk.
 */
function saveCredentials(credentials: StoredCredentials): void {
  ensureConfigDir();
  fs.writeFileSync(CREDENTIALS_PATH, JSON.stringify(credentials, null, 2));
}

/**
 * Create an OAuth2 client with the loaded client configuration.
 */
async function createOAuth2Client(projectDir?: string): Promise<OAuth2Client> {
  const { google } = await import('googleapis');
  const config = loadClientSecret(projectDir);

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
  const oAuth2Client = await createOAuth2Client(projectDir);
  const savedCredentials = loadSavedCredentials();

  if (!savedCredentials) {
    throw new Error(
      'Not authenticated. Please run: npx gas-sim auth'
    );
  }

  oAuth2Client.setCredentials({
    access_token: savedCredentials.access_token,
    refresh_token: savedCredentials.refresh_token,
    token_type: savedCredentials.token_type,
    expiry_date: savedCredentials.expiry_date,
  });

  // Check if token needs refresh
  if (savedCredentials.expiry_date && Date.now() >= savedCredentials.expiry_date) {
    const { credentials } = await oAuth2Client.refreshAccessToken();
    const updated: StoredCredentials = {
      access_token: credentials.access_token!,
      refresh_token: credentials.refresh_token ?? savedCredentials.refresh_token,
      token_type: credentials.token_type ?? 'Bearer',
      expiry_date: credentials.expiry_date!,
      scope: savedCredentials.scope,
    };
    saveCredentials(updated);
    oAuth2Client.setCredentials(credentials);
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
  ensureConfigDir();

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
  saveCredentials(credentials);

  console.log('✅ Authentication successful! Credentials saved.\n');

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

/**
 * Check if the user is currently authenticated.
 */
export function isAuthenticated(): boolean {
  const credentials = loadSavedCredentials();
  return credentials !== null;
}

/**
 * Get the path to the credentials file (for status display).
 */
export function getCredentialsPath(): string {
  return CREDENTIALS_PATH;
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
  return resolveClientSecretPath(projectDir) ?? GLOBAL_CLIENT_SECRET_PATH;
}
