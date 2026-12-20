import { Runtime } from '../src/runtime/Runtime';
import { isAuthenticated, getCredentialsPath } from '../src/auth/GoogleAuth';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const SPREADSHEET_ID = process.env.SPREADSHEET_ID;
if (!SPREADSHEET_ID) {
  console.error('Set SPREADSHEET_ID env var');
  process.exit(1);
}

// Ensure auth exists
// The temporary project has no client secret, so the global one is used.
if (!isAuthenticated()) {
  console.error('Not authenticated. Run: npx gas-sim auth');
  console.error(`Token checked: ${getCredentialsPath()}`);
  process.exit(1);
}

// Create temporary project
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gas-sim-bench-'));
const filesDir = path.join(tmpDir, 'files');
fs.mkdirSync(filesDir, { recursive: true });

fs.writeFileSync(
  path.join(tmpDir, 'gas.config.js'),
  `module.exports = { files: "./files", entry: null, services: ["SpreadsheetApp"] };`
);

// User script: perform N distinct getValue() calls and log per-call durations
const N = 1;
let userCode = `function bench_reads() {\n  var ss = SpreadsheetApp.openById("${SPREADSHEET_ID}");\n  var sheet = ss.getActiveSheet();\n  Logger.log('Bench start');\n`;
for (let i = 1; i <= N; i++) {
  userCode += `  var t0_${i} = Date.now();\n  var v_${i} = sheet.getRange("A${i}").getValue();\n  var dt_${i} = Date.now() - t0_${i};\n  Logger.log("getValue A${i}: " + dt_${i} + "ms | value=" + String(v_${i}));\n`;
}
userCode += '  return "done";\n}\n';

fs.writeFileSync(path.join(filesDir, 'Code.js'), userCode);

async function run() {
  console.log('Running SyncBridge → Google API benchmark');
  console.log(`Spreadsheet: ${SPREADSHEET_ID}`);
  console.log(`Temp project: ${tmpDir}`);

  const runtime = new Runtime();
  try {
    const result = await runtime.execute(tmpDir, 'bench_reads');

    // Print captured logs and extract timings
    const timings: number[] = [];
    console.log('\n--- Logs ---');
    for (const log of result.logs) {
      console.log(log);
      const m = /getValue A\d+: (\d+)ms/.exec(log);
      if (m) timings.push(Number(m[1]));
    }
    console.log('--- End Logs ---\n');

    if (timings.length === 0) {
      console.error('No timing samples found in logs.');
      process.exit(2);
    }

    timings.sort((a, b) => a - b);
    const sum = timings.reduce((s, v) => s + v, 0);
    const mean = sum / timings.length;
    const median = timings[Math.floor(timings.length / 2)];
    console.log('Samples:', timings.join(', '));
    console.log(`count: ${timings.length}  min: ${timings[0]}ms  mean: ${Math.round(mean)}ms  median: ${median}ms  max: ${timings[timings.length - 1]}ms`);

  } catch (err: any) {
    console.error('Benchmark failed:', err && err.stack ? err.stack : err);
    process.exit(1);
  } finally {
    // cleanup
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (e) { }
  }
}

run().catch((e) => { console.error(e); process.exit(1); });
