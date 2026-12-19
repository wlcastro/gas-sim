// ============================================================
// E2E Validation: Plain JS mode (no Google APIs)
// ============================================================
// This test runs without auth — validates that gas-sim can
// execute plain JavaScript with services: [].
//
// Usage:
//   cd packages/core
//   npx tsx tests/e2e-plain-js.ts
// ============================================================

import { Runtime } from '../src/runtime/Runtime';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gas-sim-e2e-plain-'));
const filesDir = path.join(tmpDir, 'files');
fs.mkdirSync(filesDir, { recursive: true });

// gas.config.js — no services
fs.writeFileSync(
  path.join(tmpDir, 'gas.config.js'),
  `module.exports = {
    files: "./files",
    entry: null,
    services: [],
  };`
);

// Multiple files sharing scope
fs.writeFileSync(
  path.join(filesDir, 'A_Utils.js'),
  `
var GREETING = "Hello";

function greet(name) {
  return GREETING + ", " + name + "!";
}

function fibonacci(n) {
  if (n <= 1) return n;
  var a = 0, b = 1;
  for (var i = 2; i <= n; i++) {
    var temp = b;
    b = a + b;
    a = temp;
  }
  return b;
}
`
);

fs.writeFileSync(
  path.join(filesDir, 'B_Code.js'),
  `
function main() {
  Logger.log(greet("gas-sim"));
  Logger.log("fib(10) = " + fibonacci(10));

  var data = [3, 1, 4, 1, 5, 9, 2, 6];
  data.sort(function(a, b) { return a - b; });
  Logger.log("sorted: " + JSON.stringify(data));

  var result = {
    greeting: greet("World"),
    fib10: fibonacci(10),
    sorted: data,
    date: new Date(2026, 1, 12).toISOString(),
    math: Math.round(Math.PI * 100) / 100,
  };

  Logger.log("Result: " + JSON.stringify(result));
  return result;
}

function testIsolation() {
  // These should all be undefined in the sandbox
  var checks = {
    hasRequire: typeof require !== "undefined",
    hasProcess: typeof process !== "undefined",
    hasGlobal: typeof global !== "undefined",
    hasModule: typeof module !== "undefined",
    hasFs: typeof fs !== "undefined",
    hasDirname: typeof __dirname !== "undefined",
  };

  Logger.log("Isolation checks: " + JSON.stringify(checks));

  // All should be false
  var allSecure = true;
  for (var key in checks) {
    if (checks[key] === true) {
      Logger.log("FAIL: " + key + " is accessible!");
      allSecure = false;
    }
  }

  return allSecure;
}
`
);

async function run() {
  console.log('🧪 gas-sim E2E — Plain JS Mode (no auth required)\n');

  const runtime = new Runtime();

  // Test 1: main function
  console.log('▶ Test 1: Complex JS with shared scope');
  const result1 = await runtime.execute(tmpDir, 'main');
  for (const log of result1.logs) console.log(`  📋 ${log}`);
  console.log(`  📊 Return: ${JSON.stringify(result1.returnValue)}`);
  console.log(`  ⚡ ${result1.executionTimeMs}ms | ${result1.operationsFlushed} ops`);

  const val = result1.returnValue as any;
  let pass = true;
  if (val.greeting !== 'Hello, World!') { console.log('  ❌ greeting mismatch'); pass = false; }
  if (val.fib10 !== 55) { console.log('  ❌ fib10 mismatch'); pass = false; }
  if (val.math !== 3.14) { console.log('  ❌ math mismatch'); pass = false; }
  if (result1.operationsFlushed !== 0) { console.log('  ❌ should have 0 ops'); pass = false; }
  console.log(pass ? '  ✅ PASS\n' : '  ❌ FAIL\n');

  // Test 2: VM isolation
  console.log('▶ Test 2: VM Isolation');
  const runtime2 = new Runtime();
  const result2 = await runtime2.execute(tmpDir, 'testIsolation');
  for (const log of result2.logs) console.log(`  📋 ${log}`);
  console.log(`  📊 Return: ${result2.returnValue}`);
  if (result2.returnValue !== true) { console.log('  ❌ FAIL: isolation breach'); }
  else { console.log('  ✅ PASS\n'); }

  console.log('🏁 Plain JS E2E Complete');

  // Cleanup
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

run().catch((err) => {
  console.error('Fatal:', err);
  fs.rmSync(tmpDir, { recursive: true, force: true });
  process.exit(1);
});
