// ============================================================
// executor — Executes batched SpreadsheetApp operations
// ============================================================
// Processes the operation queue by calling the Google Sheets API.
// Groups operations for efficiency using batchUpdate when possible.
// ============================================================

import type { Operation } from '../../types';
import { getAuthClient } from '../../auth/GoogleAuth';

/**
 * Execute a batch of SpreadsheetApp operations.
 * Called by Runtime.flush() after user code execution.
 *
 * All operations in the batch are for the same spreadsheetId
 * (grouping is done by OperationQueue.groupBySpreadsheet).
 *
 * @param operations - Array of operations to execute
 * @param projectDir - Project root, so the project's own OAuth client
 *                     (and therefore its token) is used
 */
export async function executeOperationBatch(
  operations: Operation[],
  projectDir?: string
): Promise<void> {
  if (operations.length === 0) return;

  const { google } = await import('googleapis');
  const auth = await getAuthClient(projectDir);
  const sheets = google.sheets({ version: 'v4', auth: auth as any });

  // Execute operations sequentially within a batch
  // Future optimization: use sheets.spreadsheets.values.batchUpdate
  // to combine multiple value updates into one API call
  for (const op of operations) {
    switch (op.method) {
      case 'spreadsheets.values.update': {
        await sheets.spreadsheets.values.update(op.params as any);
        break;
      }

      case 'spreadsheets.values.append': {
        await sheets.spreadsheets.values.append(op.params as any);
        break;
      }

      case 'spreadsheets.values.clear': {
        await sheets.spreadsheets.values.clear(op.params as any);
        break;
      }

      default:
        console.warn(`[gas-sim] Unknown operation method: ${op.method}`);
    }
  }
}
