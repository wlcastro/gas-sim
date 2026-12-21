// ============================================================
// E2E Validation: Full SpreadsheetApp Flow
// ============================================================
//
// This script validates the COMPLETE gas-sim flow against a
// real Google Spreadsheet. Run it manually after setting up auth.
//
// Prerequisites:
//   1. npx gas-sim auth (completed successfully)
//   2. Set SPREADSHEET_ID below to a real spreadsheet you own
//
// Usage:
//   cd packages/core
//   SPREADSHEET_ID=<your-id> npx tsx e2e/e2e-spreadsheet.ts
//
// What this test does:
//   1. openById — opens a real spreadsheet
//   2. getActiveSheet — gets the first sheet
//   3. getSheetByName — gets a sheet by name
//   4. getRange("A1") — gets a single cell
//   5. getValue — reads the current value of A1
//   6. setValue — writes a new value to A1
//   7. setValue (multiple) — writes to A2 and A3 in same flush
//   8. setValues — writes a 2D array to B1:C2
//   9. getValues — reads back the 2D array
//  10. Reports how many Sheets API calls each test made
//
// Writes go to the API immediately (no queue), so each setValue or
// setValues is one API call; see docs/architecture.md.
//
// The script uses the Runtime directly (not the CLI) for
// maximum control and validation.
// ============================================================

import { Runtime } from '../src/runtime/Runtime';
import type { SyncExecutor, SyncOperation } from '../src/types';
import { isAuthenticated, getCredentialsPath } from '../src/auth/GoogleAuth';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const SPREADSHEET_ID = process.env.SPREADSHEET_ID;

if (!SPREADSHEET_ID) {
  console.error('❌ Set SPREADSHEET_ID environment variable');
  console.error('   SPREADSHEET_ID=<your-id> npx tsx e2e/e2e-spreadsheet.ts');
  process.exit(1);
}

// Check auth exists
// The temporary project below has no client secret of its own, so the
// global one (and its token) is used, as checked here.
if (!isAuthenticated()) {
  console.error('❌ Not authenticated. Run: npx gas-sim auth');
  console.error(`   Token checked: ${getCredentialsPath()}`);
  process.exit(1);
}

// Create a temporary project with the test code
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gas-sim-e2e-'));
const filesDir = path.join(tmpDir, 'files');
fs.mkdirSync(filesDir, { recursive: true });

// gas.config.js
fs.writeFileSync(
  path.join(tmpDir, 'gas.config.js'),
  `module.exports = {
    files: "./files",
    entry: null,
    services: ["SpreadsheetApp"],
  };`
);

// ============================================================
// Test 1: Read + Write single value
// ============================================================
fs.writeFileSync(
  path.join(filesDir, 'Code.js'),
  `
function test_readWrite() {
  var ss = SpreadsheetApp.openById("${SPREADSHEET_ID}");
  Logger.log("Opened spreadsheet: " + ss.getName());

  var sheet = ss.getActiveSheet();
  Logger.log("Active sheet: " + sheet.getName());

  // Read current value
  var range = sheet.getRange("A1");
  var oldValue = range.getValue();
  Logger.log("Old A1 value: " + oldValue);

  // Write a timestamped value
  var timestamp = new Date().toISOString();
  range.setValue("gas-sim-e2e: " + timestamp);
  Logger.log("Set A1 to: gas-sim-e2e: " + timestamp);

  return { oldValue: oldValue, newValue: "gas-sim-e2e: " + timestamp };
}

function test_multipleWrites() {
  var ss = SpreadsheetApp.openById("${SPREADSHEET_ID}");
  var sheet = ss.getActiveSheet();

  // Each setValue is sent to the API immediately: 4 write calls
  sheet.getRange("A2").setValue("Row 2");
  sheet.getRange("A3").setValue("Row 3");
  sheet.getRange("A4").setValue(42);
  sheet.getRange("A5").setValue(true);

  Logger.log("Wrote 4 cells, one API call each");
  return "4 writes sent";
}

function test_setValues() {
  var ss = SpreadsheetApp.openById("${SPREADSHEET_ID}");
  var sheet = ss.getActiveSheet();

  // Write a 2x2 block
  sheet.getRange("B1:C2").setValues([
    ["B1-value", "C1-value"],
    ["B2-value", "C2-value"],
  ]);

  Logger.log("Set 2x2 block at B1:C2");
  return "block written";
}

function test_getValues() {
  var ss = SpreadsheetApp.openById("${SPREADSHEET_ID}");
  var sheet = ss.getActiveSheet();

  var values = sheet.getRange("B1:C2").getValues();
  Logger.log("Read B1:C2: " + JSON.stringify(values));
  return values;
}

function test_getSheetByName() {
  var ss = SpreadsheetApp.openById("${SPREADSHEET_ID}");
  var sheet = ss.getActiveSheet();
  var name = sheet.getName();

  // Get the same sheet by name
  var sameSheet = ss.getSheetByName(name);
  if (sameSheet === null) {
    Logger.log("ERROR: getSheetByName returned null for " + name);
    return false;
  }

  Logger.log("getSheetByName('" + name + "') → " + sameSheet.getName());
  return sameSheet.getName() === name;
}

function test_rangeNotations() {
  var ss = SpreadsheetApp.openById("${SPREADSHEET_ID}");
  var sheet = ss.getActiveSheet();

  // Test row/column notation
  var range1 = sheet.getRange(1, 1);  // A1
  var val1 = range1.getA1Notation();

  var range2 = sheet.getRange(1, 2, 2, 2); // B1:C2
  var val2 = range2.getA1Notation();

  Logger.log("getRange(1,1) → " + val1);
  Logger.log("getRange(1,2,2,2) → " + val2);

  return { a1: val1, block: val2 };
}
`
);

/** Sheets methods that only read; every other Sheets method writes. */
const READ_METHODS = new Set(['spreadsheets.get', 'spreadsheets.values.get']);

async function runTest(name: string, fn: string): Promise<void> {
  console.log(`\n${'='.repeat(60)}`);
  console.log(`▶ ${name}`);
  console.log('='.repeat(60));

  const runtime = new Runtime();

  // Count the Sheets API calls the test makes. Writes are sent
  // immediately, so this, not operationsFlushed, shows the real cost.
  const calls = { read: 0, write: 0 };
  const executor = runtime.syncExecutor;
  const execute = executor.execute.bind(executor) as SyncExecutor['execute'];
  executor.execute = <T>(operation: SyncOperation): T => {
    if (operation.service === 'sheets') {
      if (READ_METHODS.has(operation.method)) calls.read++;
      else calls.write++;
    }
    return execute<T>(operation);
  };

  try {
    const result = await runtime.execute(tmpDir, fn);

    // Print logs
    for (const log of result.logs) {
      console.log(`  📋 ${log}`);
    }

    console.log(`  📊 Return: ${JSON.stringify(result.returnValue)}`);
    console.log(
      `  ⚡ ${result.executionTimeMs}ms | API calls: ${calls.read} read, ${calls.write} write` +
      (result.operationsFlushed > 0 ? ` | ${result.operationsFlushed} queued op(s) flushed` : '')
    );
    console.log(`  ✅ PASS`);
  } catch (err: any) {
    console.error(`  ❌ FAIL: ${err.message}`);
    if (err.stack) console.error(`  ${err.stack}`);
  }
}

async function main() {
  console.log('🧪 gas-sim E2E Validation');
  console.log(`📄 Spreadsheet ID: ${SPREADSHEET_ID}`);
  console.log(`📁 Temp project: ${tmpDir}`);

  await runTest('1. Read + Write single value', 'test_readWrite');
  await runTest('2. Multiple writes', 'test_multipleWrites');
  await runTest('3. setValues (2D block)', 'test_setValues');
  await runTest('4. getValues (read 2D block)', 'test_getValues');
  await runTest('5. getSheetByName', 'test_getSheetByName');
  await runTest('6. Range notations (row/col)', 'test_rangeNotations');

  console.log(`\n${'='.repeat(60)}`);
  console.log('🏁 E2E Validation Complete');
  console.log('='.repeat(60));

  // Cleanup
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

main().catch((err) => {
  console.error('Fatal error:', err);
  fs.rmSync(tmpDir, { recursive: true, force: true });
  process.exit(1);
});
