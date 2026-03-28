// ============================================================
// UrlFetchApp — GAS-compatible UrlFetchApp service
// ============================================================

import type { Runtime } from '../../runtime/Runtime';
import type { ExecutionContext } from '../../types';
import { HTTPResponse } from './HTTPResponse';

export interface UrlFetchParams {
  method?: 'get' | 'post' | 'put' | 'delete';
  headers?: Record<string, string>;
  payload?: string;
}

export function createUrlFetchAppFactory(
  runtime: Runtime,
  _executionContext: ExecutionContext
) {
  return {
    fetch(url: string, params: UrlFetchParams = {}) {
      if (!url || typeof url !== 'string') {
        throw new Error('UrlFetchApp.fetch requires a URL string');
      }

      // Validate URL correctness (Node URL parsing). Throws for invalid URL.
      try {
        new URL(url);
      } catch (err) {
        throw new Error(`UrlFetchApp.fetch invalid URL: ${url}`);
      }

      const method = (params.method ?? 'get').toString().toUpperCase();
      if (!['GET', 'POST', 'PUT', 'DELETE'].includes(method)) {
        throw new Error(`UrlFetchApp.fetch unsupported method: ${params.method}`);
      }

      const options: Record<string, unknown> = {
        method,
        headers: params.headers ? { ...params.headers } : {},
      };

      if (params.payload !== undefined) {
        if (typeof params.payload !== 'string') {
          throw new Error('UrlFetchApp.fetch payload must be a string');
        }
        options.body = params.payload;
      }

      const response = runtime.syncExecutor.execute<{
        status: number;
        headers: Record<string, string>;
        body: string;
      }>({
        service: 'urlfetch',
        method: 'fetch',
        params: {
          url,
          options,
        },
      });

      return new HTTPResponse(response);
    },
  };
}
