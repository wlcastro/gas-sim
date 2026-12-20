// ============================================================
// run command — Executes user function via the runtime
// ============================================================

import path from 'node:path';
import chalk from 'chalk';
import { Runtime } from '@gas-sim/core';
import { formatError } from './formatError';

export async function runCommand(
  functionName: string,
  projectDir: string
): Promise<void> {
  const resolvedDir = path.resolve(projectDir);

  console.log(
    chalk.blue(`\n▶ gas-sim`) +
    chalk.gray(` executing `) +
    chalk.white.bold(functionName) +
    chalk.gray(` from ${resolvedDir}\n`)
  );

  const runtime = new Runtime(undefined, resolvedDir);

  try {
    const result = await runtime.execute(resolvedDir, functionName);

    // Print captured logs
    if (result.logs.length > 0) {
      console.log(chalk.gray('--- Logs ---'));
      for (const log of result.logs) {
        console.log(log);
      }
      console.log(chalk.gray('--- End Logs ---\n'));
    }

    // Print result summary
    if (result.returnValue !== undefined) {
      console.log(chalk.green('Return value:'), result.returnValue);
    }

    console.log(
      chalk.green(`\n✓ Completed`) +
      chalk.gray(` in ${result.executionTimeMs}ms`) +
      chalk.gray(` | ${result.operationsFlushed} operation(s) flushed`)
    );
  } catch (error: unknown) {
    const { title, details } = formatError(error);
    console.error(chalk.red(`\n✗ ${title}`));

    if (details.length > 0) {
      console.error(chalk.gray(details.join('\n')));
    }

    process.exit(1);
  }
}
