// ============================================================
// run command — Executes user function via the runtime
// ============================================================
// The run is shown like the GAS "Execution log": a Notice when it
// starts, every Logger/console entry with its time and level, then
// "Execution completed" or the error with its user frames. The log
// style comes from --log-style, GAS_SIM_LOG_STYLE or gas.config.js
// (see executionLog.ts).
// ============================================================

import fs from 'node:fs';
import path from 'node:path';
import { inspect } from 'node:util';
import chalk from 'chalk';
import {
  FALLBACK_TIME_ZONE,
  Runtime,
  loadConfig,
  resolveScriptTimeZone,
  type GasConfig,
  type LogStyle,
} from '@gas-sim/core';
import { formatError } from './formatError';
import {
  renderExecutionLog,
  resolveLogStyle,
  type SummaryLine,
  type ViewEntry,
} from './executionLog';

export interface RunOptions {
  /** Value of --log-style, if given. */
  logStyle?: string;
}

/** gas.config.js, or undefined when it is missing or broken. */
function readConfig(projectDir: string): GasConfig | undefined {
  if (!fs.existsSync(path.join(projectDir, 'gas.config.js'))) return undefined;
  try {
    return loadConfig(projectDir);
  } catch {
    // The run loads the config again and reports the error in the log.
    return undefined;
  }
}

/** Warning shown when the run falls back to FALLBACK_TIME_ZONE. */
export function timeZoneWarning(config: GasConfig | undefined): string | undefined {
  if (config === undefined || !resolveScriptTimeZone(config).isFallback) return undefined;
  return (
    `gas.config.js has no timeZone, so the run uses ${FALLBACK_TIME_ZONE}. ` +
    `Set timeZone, for example 'America/Sao_Paulo'.`
  );
}

function formatValue(value: unknown): string {
  return typeof value === 'string' ? value : inspect(value, { depth: 4 });
}

export async function runCommand(
  functionName: string,
  projectDir: string,
  options: RunOptions = {}
): Promise<void> {
  const resolvedDir = path.resolve(projectDir);
  const config = readConfig(resolvedDir);

  let style: LogStyle;
  try {
    style = resolveLogStyle({
      flag: options.logStyle,
      env: process.env.GAS_SIM_LOG_STYLE,
      config: config?.logStyle,
      isTTY: Boolean(process.stdout.isTTY),
    });
  } catch (error: unknown) {
    console.error(chalk.red(`✗ ${(error as Error).message}`));
    process.exit(1);
  }

  const warning = timeZoneWarning(config);
  if (warning !== undefined) console.warn(chalk.yellow(`⚠ ${warning}`));

  const entries: ViewEntry[] = [
    { time: new Date(), level: 'Notice', message: 'Execution started' },
  ];
  const summary: SummaryLine[] = [];
  const startTime = Date.now();
  const runtime = new Runtime(undefined, resolvedDir);
  let failed = false;

  try {
    const result = await runtime.execute(resolvedDir, functionName);
    entries.push(...result.logEntries);
    entries.push({ time: new Date(), level: 'Notice', message: 'Execution completed' });

    if (result.returnValue !== undefined) {
      summary.push({ text: `Return value: ${formatValue(result.returnValue)}`, tone: 'muted' });
    }
    summary.push({
      text:
        `Completed in ${result.executionTimeMs}ms · ` +
        `${result.operationsFlushed} operation(s) flushed`,
      tone: 'success',
    });
  } catch (error: unknown) {
    failed = true;
    // Entries written before the error are still part of the log.
    entries.push(...runtime.getLogEntries());
    const { title, frames, details } = formatError(error);
    entries.push({ time: new Date(), level: 'Error', message: title, frames, details });
    summary.push({ text: `Failed after ${Date.now() - startTime}ms`, tone: 'failure' });
  }

  console.log(
    renderExecutionLog(entries, {
      style,
      color: chalk.level > 0 && !process.env.NO_COLOR,
      width: process.stdout.columns ?? 80,
      title: `gas-sim run ${functionName}`,
      summary,
    })
  );

  if (failed) process.exit(1);
}
