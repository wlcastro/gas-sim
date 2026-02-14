const { ExecSyncBridge } = require('../dist/index.js');
const cp = require('child_process');

function measureBaseline(iterations = 20) {
  const times = [];
  for (let i = 0; i < iterations; i++) {
    const t0 = Date.now();
    cp.execFileSync(process.execPath, ['-e', 'console.log(JSON.stringify({ok:1}))'], {
      encoding: 'utf8',
      timeout: 30_000,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    times.push(Date.now() - t0);
  }
  return times;
}

function measureSyncBridgeAuthPath(iterations = 20) {
  const times = [];
  const bridge = new ExecSyncBridge();
  for (let i = 0; i < iterations; i++) {
    const op = { service: 'noop', method: 'noop', params: {} };
    const t0 = Date.now();
    try {
      bridge.execute(op);
    } catch (err) {
      // expected: worker will throw (unknown service) after auth
    }
    times.push(Date.now() - t0);
  }
  return times;
}

function summarize(times) {
  const sorted = [...times].sort((a, b) => a - b);
  const sum = times.reduce((s, v) => s + v, 0);
  const mean = sum / times.length;
  const median = sorted[Math.floor(sorted.length / 2)];
  const min = sorted[0];
  const max = sorted[sorted.length - 1];
  const sq = times.reduce((s, v) => s + Math.pow(v - mean, 2), 0);
  const std = Math.sqrt(sq / times.length);
  return { count: times.length, min, mean: Math.round(mean), median, max, std: Math.round(std) };
}

function printResults(label, times) {
  const s = summarize(times);
  console.log(`\n=== ${label} ===`);
  console.log(`runs: ${s.count}`);
  console.log(`min: ${s.min}ms  mean: ${s.mean}ms  median: ${s.median}ms  max: ${s.max}ms  std: ${s.std}ms`);
  console.log(`samples: ${times.join(', ')}`);
}

function measureWorkerDirect(iterations = 20) {
  const times = [];
  // Path to compiled worker (exists in dist/runtime)
  const workerPath = require.resolve('../dist/runtime/sync-bridge-worker.js');
  for (let i = 0; i < iterations; i++) {
    const op = JSON.stringify({ service: 'noop', method: 'noop', params: {} });
    const t0 = Date.now();
    try {
      cp.execFileSync(process.execPath, [workerPath, op], {
        encoding: 'utf8',
        timeout: 30_000,
        stdio: ['pipe', 'pipe', 'pipe'],
        env: process.env,
      });
    } catch (err) {
      // expected to throw (unknown service) after auth
    }
    times.push(Date.now() - t0);
  }
  return times;
}

function run() {
  console.log('Running sync-bridge microbench (20 iterations each)...');
  const baseline = measureBaseline(20);
  printResults('baseline: node process spawn (+ small exec)', baseline);

  // ExecSyncBridge could not find the worker in dist path in some builds;
  // measure the worker directly to capture full worker-auth spawn cost.
  console.log('\n-- direct worker spawn (5 iterations) starting --');
  const direct = measureWorkerDirect(5);
  console.log('-- direct worker spawn finished --');
  printResults('direct worker spawn (auth path inside worker)', direct);

  // If ExecSyncBridge is available, include it too (best-effort)
  try {
    const bridge = measureSyncBridgeAuthPath(20);
    printResults('ExecSyncBridge -> worker (auth path, then throws)', bridge);
  } catch (err) {
    console.log('\nExecSyncBridge measurement skipped: %s', err.message);
  }
}

run();
