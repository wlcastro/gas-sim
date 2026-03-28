// ============================================================
// worker-thread — Persistent worker for WorkerSyncBridge
// ============================================================
// Runs in a worker_thread. Loads googleapis and auth ONCE on
// first request, then reuses them for all subsequent operations.
//
// Communication protocol:
//   Commands:  Main → Worker via parentPort (worker.postMessage)
//   Responses: Worker → Main via transferred MessagePort (port2)
//              so Main can use receiveMessageOnPort(port1)
//   Sync:      SharedArrayBuffer + Atomics.wait/notify
//
// Message format:
//   Command:  { id, op: SyncOperation, sab: SharedArrayBuffer, projectDir? }
//   Response: { id, data?, error? }
//
// Sequence per call:
//   1. Main posts command on parentPort
//   2. Main blocks with Atomics.wait(sab, 0, 0)
//   3. Worker receives command, executes async operation
//   4. Worker posts result on responsePort (port2)
//   5. Worker does Atomics.store(sab, 0, 1) + Atomics.notify(sab, 0)
//   6. Main wakes, reads result via receiveMessageOnPort(port1)
// ============================================================

import { parentPort, workerData } from 'node:worker_threads';
import type { MessagePort } from 'node:worker_threads';
import { getAuthClient } from '../auth/GoogleAuth';

if (!parentPort) {
  throw new Error('worker-thread.ts must be run inside a Worker');
}

// The response port was transferred from main thread via workerData
const responsePort: MessagePort = workerData.responsePort;

interface WorkerCommand {
  id: number;
  op: {
    service: string;
    method: string;
    params: Record<string, unknown>;
  };
  sab: SharedArrayBuffer;
  projectDir?: string;
}

// --- Cached singletons (loaded once, reused for all calls) ---
let cachedAuth: unknown = null;
let sheetsApi: any = null;
let googleModule: any = null;

async function ensureInitialized(projectDir?: string): Promise<void> {
  if (!googleModule) {
    googleModule = await import('googleapis');
  }
  if (!cachedAuth) {
    cachedAuth = await getAuthClient(projectDir);
  }
  if (!sheetsApi) {
    sheetsApi = googleModule.google.sheets({
      version: 'v4',
      auth: cachedAuth as any,
    });
  }
}

async function executeOperation(
  operation: WorkerCommand['op']
): Promise<unknown> {
  switch (operation.service) {
    case 'sheets':
      return executeSheetsOperation(operation);
    case 'urlfetch':
      return executeUrlFetchOperation(operation);
    default:
      throw new Error(`Unknown service: ${operation.service}`);
  }
}

function isTlsError(err: any): boolean {
  const message = err?.message?.toLowerCase?.() || '';
  const cause = err?.cause?.message?.toLowerCase?.() || '';
  const text = `${message} ${cause}`;

  return (
    text.includes('certificate') ||
    text.includes('ssl') ||
    text.includes('unable to get local issuer') ||
    text.includes('self signed')
  );
}

function tlsErrorMessage(err: any): string {
  const msg = err?.message || 'Unknown certificate error';
  const cause = err?.cause?.message || '';
  const code = err?.code ? ` (${err.code})` : '';
  const detail = [msg, cause].filter(Boolean).join(' | ');

  return `\nOriginal error: ${detail}${code}`;
}

async function executeUrlFetchOperation(
  operation: WorkerCommand['op']
): Promise<unknown> {
  if (operation.method !== 'fetch') {
    throw new Error(`Unknown urlfetch method: ${operation.method}`);
  }

  const url = operation.params.url as string;
  const options = operation.params.options as {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
  };

  if (!url || typeof url !== 'string') {
    throw new Error('UrlFetchApp.fetch requires a url string');
  }

  const normalizedOptions: RequestInit = {
    method: options?.method?.toString().toUpperCase() ?? 'GET',
    headers: options?.headers,
    body: options?.body,
  };

  try {
    const response = await fetch(url, normalizedOptions);
    const text = await response.text();
    const headers: Record<string, string> = {};

    response.headers.forEach((value, key) => {
      headers[key] = value;
    });

    return {
      status: response.status,
      headers,
      body: text,
    };
  } catch (err: unknown) {
    if (err instanceof Error) {
      const message = err.message || '';
      const causeMessage =
        err.cause instanceof Error ? err.cause.message : '';
      const lower = `${message} ${causeMessage}`.toLowerCase();
      const isTls =
        lower.includes('certificate') ||
        lower.includes('ssl') ||
        lower.includes('unable to get local issuer') ||
        lower.includes('self signed');

      if (isTls) {
        throw new Error([
          '[gas-sim] UrlFetchApp TLS/SSL error',
          '',
          'Your environment cannot validate HTTPS certificates.',
          '',
          'This usually happens in minimal or containerized environments',
          'where CA certificates are missing or not configured.',
          '',
          'Fix:',
          '- Install CA certificates in your system',
          '- Ensure your runtime can validate HTTPS connections',
          '',
          'Common solutions:',
          '- Install a CA certificates package for your OS',
          '- Configure Node.js using NODE_EXTRA_CA_CERTS if necessary',
          '',
          `${tlsErrorMessage(err)}`,
        ].join('\n'));
      }
    }
    throw err;
  }
}

async function executeSheetsOperation(
  operation: WorkerCommand['op']
): Promise<unknown> {
  switch (operation.method) {
    case 'spreadsheets.values.get': {
      const response = await sheetsApi.spreadsheets.values.get(
        operation.params
      );
      return response.data;
    }
    case 'spreadsheets.get': {
      const response = await sheetsApi.spreadsheets.get(operation.params);
      return response.data;
    }
    case 'spreadsheets.batchUpdate': {
      const response = await sheetsApi.spreadsheets.batchUpdate(
        operation.params
      );
      return response.data;
    }
    case 'spreadsheets.values.append': {
      const response = await sheetsApi.spreadsheets.values.append(
        operation.params
      );
      return response.data;
    }
    case 'spreadsheets.values.update': {
      const response = await sheetsApi.spreadsheets.values.update(
        operation.params
      );
      return response.data;
    }
    case 'spreadsheets.values.clear': {
      const response = await sheetsApi.spreadsheets.values.clear(
        operation.params
      );
      return response.data;
    }
    default:
      throw new Error(`Unknown sheets method: ${operation.method}`);
  }
}

// --- Message handler ---
parentPort.on('message', async (msg: WorkerCommand) => {
  const lock = new Int32Array(msg.sab);

  try {
    if (msg.op.service === 'sheets') {
      await ensureInitialized(msg.projectDir);
    }
    const data = await executeOperation(msg.op);

    // Post result on the response port (NOT parentPort)
    // so main can read it synchronously via receiveMessageOnPort
    responsePort.postMessage({ id: msg.id, data });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    responsePort.postMessage({ id: msg.id, error: message });
  } finally {
    // Signal main thread AFTER posting the result.
    // postMessage serializes synchronously, so the message is
    // already in port1's queue by the time main wakes up.
    Atomics.store(lock, 0, 1);
    Atomics.notify(lock, 0);
  }
});
