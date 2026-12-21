import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browserCommand } from './openBrowser';

const URL = 'https://accounts.google.com/o/oauth2/v2/auth?a=1&b=2';

test('browserCommand: one command per platform, URL as a single argument', () => {
  assert.deepEqual(browserCommand(URL, 'darwin'), { command: 'open', args: [URL] });
  assert.deepEqual(browserCommand(URL, 'linux'), { command: 'xdg-open', args: [URL] });
  assert.deepEqual(browserCommand(URL, 'win32'), {
    command: 'rundll32',
    args: ['url.dll,FileProtocolHandler', URL],
  });
});
