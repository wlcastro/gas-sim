// ============================================================
// sync-bridge-worker — Child process for synchronous reads
// ============================================================
// This script is invoked by ExecSyncBridge via execFileSync.
// It receives an operation as a JSON command-line argument,
// executes the corresponding Google API call, and outputs
// the result as JSON to stdout.
// ============================================================

import { getAuthClient } from '../auth/GoogleAuth';

interface WorkerOperation {
  service: string;
  method: string;
  params: Record<string, unknown>;
}

async function main(): Promise<void> {
  try {
    const operationJson = process.argv[2];
    if (!operationJson) {
      throw new Error('No operation provided');
    }

    // argv[3] is the optional projectDir for local-first client_secret lookup
    const projectDir = process.argv[3] || undefined;

    const operation: WorkerOperation = JSON.parse(operationJson);
    const result = await executeOperation(operation, projectDir);

    // Output result as JSON to stdout
    process.stdout.write(JSON.stringify({ data: result }));
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    process.stdout.write(JSON.stringify({ error: message }));
    process.exit(1);
  }
}

async function executeOperation(
  operation: WorkerOperation,
  projectDir?: string
): Promise<unknown> {
  const auth = await getAuthClient(projectDir);

  switch (operation.service) {
    case 'sheets':
      return executeSheetsOperation(auth, operation);
    case 'urlfetch':
      return executeUrlFetchOperation(operation);
    default:
      throw new Error(`Unknown service: ${operation.service}`);
  }
}

async function executeSheetsOperation(
  auth: unknown,
  operation: WorkerOperation
): Promise<unknown> {
  // Dynamic import to avoid loading googleapis unless needed
  const { google } = await import('googleapis');
  const sheets = google.sheets({ version: 'v4', auth: auth as any });

  switch (operation.method) {
    case 'spreadsheets.values.get': {
      const response = await sheets.spreadsheets.values.get(
        operation.params as any
      );
      return response.data;
    }

    case 'spreadsheets.get': {
      const response = await sheets.spreadsheets.get(
        operation.params as any
      );
      return response.data;
    }

    case 'spreadsheets.batchUpdate': {
      const response = await sheets.spreadsheets.batchUpdate(
        operation.params as any
      );
      return response.data;
    }

    case 'spreadsheets.values.append': {
      const response = await sheets.spreadsheets.values.append(
        operation.params as any
      );
      return response.data;
    }

    case 'spreadsheets.values.update': {
      const response = await sheets.spreadsheets.values.update(
        operation.params as any
      );
      return response.data;
    }

    case 'spreadsheets.values.clear': {
      const response = await sheets.spreadsheets.values.clear(
        operation.params as any
      );
      return response.data;
    }

    default:
      throw new Error(`Unknown sheets method: ${operation.method}`);
  }
}

async function executeUrlFetchOperation(
  operation: WorkerOperation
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
}

// Run immediately when invoked as a script
main();
