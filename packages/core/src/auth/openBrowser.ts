// ============================================================
// Open a URL in the default browser, without a dependency.
// ============================================================

import { spawn } from 'node:child_process';

/**
 * The command that opens `url` in the default browser on `platform`.
 * No shell is involved: the URL is one argument, so characters such
 * as `&` in a query string are passed through as they are.
 */
export function browserCommand(
  url: string,
  platform: NodeJS.Platform = process.platform
): { command: string; args: string[] } {
  if (platform === 'darwin') return { command: 'open', args: [url] };
  if (platform === 'win32') {
    return { command: 'rundll32', args: ['url.dll,FileProtocolHandler', url] };
  }
  return { command: 'xdg-open', args: [url] };
}

/**
 * Try to open `url` in the default browser. Only http(s) URLs are
 * opened. Never throws and never waits: where no browser can be
 * started (a container, SSH, a headless server) nothing happens, and
 * the caller is expected to have printed the URL already.
 */
export function openBrowser(url: string): void {
  if (!/^https?:\/\//i.test(url)) return;
  const { command, args } = browserCommand(url);
  try {
    const child = spawn(command, args, { stdio: 'ignore', detached: true, windowsHide: true });
    child.on('error', () => {});
    child.unref();
  } catch {
    // No browser to open; the URL was already printed.
  }
}
