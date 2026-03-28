import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Runtime } from '../../runtime/Runtime';
import { createUrlFetchAppFactory } from './UrlFetchApp';
import type { SyncExecutor, SyncOperation } from '../../types';

class MockSyncExecutor implements SyncExecutor {
  calls: SyncOperation[] = [];
  responses = new Map<string, unknown>();

  onMethod(method: string, response: unknown): void {
    this.responses.set(method, response);
  }

  execute<T>(operation: SyncOperation): T {
    this.calls.push(operation);
    const response = this.responses.get(operation.method);
    if (response === undefined) {
      throw new Error(`MockSyncExecutor: no response for ${operation.method}`);
    }
    return response as T;
  }

  callsFor(method: string): SyncOperation[] {
    return this.calls.filter((c) => c.method === method);
  }
}

describe('UrlFetchApp.fetch', () => {
  it('returns content, status, and headers for GET', () => {
    const mock = new MockSyncExecutor();
    mock.onMethod('fetch', {
      status: 200,
      headers: { 'content-type': 'text/plain' },
      body: 'hello',
    });

    const runtime = new Runtime(mock);
    const urlFetchApp = createUrlFetchAppFactory(runtime, {});

    const response = (urlFetchApp as any).fetch('https://example.com');

    assert.equal(response.getResponseCode(), 200);
    assert.equal(response.getContentText(), 'hello');
    assert.equal(response.getHeaders()['content-type'], 'text/plain');

    assert.equal(mock.callsFor('fetch').length, 1);
    const call = mock.callsFor('fetch')[0];
    assert.equal(call.service, 'urlfetch');
    assert.equal(call.method, 'fetch');
    assert.equal((call.params as any).url, 'https://example.com');
  });

  it('supports POST with payload', () => {
    const mock = new MockSyncExecutor();
    mock.onMethod('fetch', {
      status: 201,
      headers: { 'content-type': 'application/json' },
      body: '{"ok":true}',
    });

    const runtime = new Runtime(mock);
    const urlFetchApp = createUrlFetchAppFactory(runtime, {});

    const response = (urlFetchApp as any).fetch('https://example.com/api', {
      method: 'post',
      headers: { 'Content-Type': 'application/json' },
      payload: '{"name":"x"}',
    });

    assert.equal(response.getResponseCode(), 201);
    assert.equal(response.getContentText(), '{"ok":true}');

    const call = mock.callsFor('fetch')[0];
    assert.equal((call.params as any).options.method, 'POST');
    assert.equal((call.params as any).options.body, '{"name":"x"}');
  });

  it('does not throw on 404 but returns status code', () => {
    const mock = new MockSyncExecutor();
    mock.onMethod('fetch', {
      status: 404,
      headers: {},
      body: 'not found',
    });

    const runtime = new Runtime(mock);
    const urlFetchApp = createUrlFetchAppFactory(runtime, {});

    const response = (urlFetchApp as any).fetch('https://example.com/missing');

    assert.equal(response.getResponseCode(), 404);
    assert.equal(response.getContentText(), 'not found');
  });

  it('throws for invalid URL', () => {
    const mock = new MockSyncExecutor();
    const runtime = new Runtime(mock);
    const urlFetchApp = createUrlFetchAppFactory(runtime, {});

    assert.throws(() => {
      (urlFetchApp as any).fetch('ht!tp://invalid-url');
    }, /UrlFetchApp.fetch invalid URL/);
  });
});
