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
import http from 'node:http';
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
 * Load OAuth client configuration.
 * Looks in project-local .gas-sim/ first, then ~/.gas-sim/.
 */
function loadClientSecret(projectDir?: string): OAuthClientConfig {
  const resolvedPath = resolveClientSecretPath(projectDir);

  if (!resolvedPath) {
    const localHint = projectDir
      ? `  • ${path.join(projectDir, '.gas-sim', 'client_secret.json')}  (project)\n`
      : '';
    throw new Error(
      `OAuth client configuration not found.\n` +
      `Please download your OAuth 2.0 client credentials from the Google Cloud Console\n` +
      `and save them to one of these locations:\n\n` +
      localHint +
      `  • ${GLOBAL_CLIENT_SECRET_PATH}  (global)\n\n` +
      `Steps:\n` +
      `  1. Go to https://console.cloud.google.com/apis/credentials\n` +
      `  2. Create an OAuth 2.0 Client ID (type: Desktop App)\n` +
      `  3. Download the JSON file\n` +
      `  4. Save it as one of the paths above`
    );
  }

  const content = fs.readFileSync(resolvedPath, 'utf8');
  return JSON.parse(content);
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
    redirect_uris,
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

  // Open browser
  try {
    const openModule = await import('open');
    await openModule.default(authUrl);
  } catch {
    // open may fail in headless environments — URL was already printed
  }

  // Wait for the callback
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
 * Wait for Google's OAuth callback on the running server.
 * Google redirects to http://localhost:<port>?code=...&scope=...
 * (root path, no /oauth2callback).
 */
function waitForAuthCode(
  server: http.Server,
  port: number
): Promise<string> {
  return new Promise((resolve, reject) => {
    server.on('request', (req: http.IncomingMessage, res: http.ServerResponse) => {
      const reqUrl = new URL(req.url!, `http://localhost:${port}`);
      const code = reqUrl.searchParams.get('code');
      const error = reqUrl.searchParams.get('error');

      if (error) {
        res.writeHead(400, { 'Content-Type': 'text/html' });
        res.end('<h1>Authorization failed</h1><p>You can close this tab.</p>');
        server.close();
        reject(new Error(`Authorization denied: ${error}`));
        return;
      }

      if (code) {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(
          '<h1>&#10003; Authorization successful!</h1>' +
          '<p>You can close this tab and return to the terminal.</p>'
        );
        server.close();
        resolve(code);
        return;
      }

      // Ignore requests without code (e.g. favicon)
      res.writeHead(204);
      res.end();
    });

    // Timeout after 5 minutes
    setTimeout(() => {
      server.close();
      reject(new Error('Authorization timed out (5 minutes)'));
    }, 5 * 60 * 1000);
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
 * Get the resolved path to the client secret file.
 * Checks project-local first, then global.
 * Returns the global path as default hint if neither exists.
 */
export function getClientSecretPath(projectDir?: string): string {
  return resolveClientSecretPath(projectDir) ?? GLOBAL_CLIENT_SECRET_PATH;
}
