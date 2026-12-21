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
  MANIFEST_NAME,
  Runtime,
  loadConfig,
  loadProjectManifest,
  resolveLibraries,
  resolveScriptTimeZone,
  type GasConfig,
  type LogStyle,
  type ProjectManifest,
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

/** files/appsscript.json, or undefined when there is none or it is broken. */
function readManifest(config: GasConfig | undefined, projectDir: string): ProjectManifest | undefined {
  if (config === undefined) return undefined;
  try {
    return loadProjectManifest(config, projectDir);
  } catch {
    // The run reads it again and reports the error in the log.
    return undefined;
  }
}

/**
 * Warning about the time zone of the run: it fell back to
 * FALLBACK_TIME_ZONE, or gas.config.js and files/appsscript.json name
 * different zones (the run uses the config's; the build refuses).
 */
export function timeZoneWarning(
  config: GasConfig | undefined,
  manifest?: ProjectManifest
): string | undefined {
  if (config === undefined) return undefined;
  const resolved = resolveScriptTimeZone(config, manifest);
  if (resolved.conflict !== undefined) {
    return (
      `gas.config.js has timeZone '${resolved.conflict.config}' but files/${MANIFEST_NAME} ` +
      `has '${resolved.conflict.manifest}'. The run uses '${resolved.conflict.config}', ` +
      `and gas-sim build refuses until they are the same.`
    );
  }
  if (!resolved.isFallback) return undefined;
  const source = manifest === undefined
    ? 'gas.config.js has no timeZone'
    : `Neither gas.config.js nor files/${MANIFEST_NAME} has a timeZone`;
  return `${source}, so the run uses ${FALLBACK_TIME_ZONE}. Set timeZone, for example 'America/Sao_Paulo'.`;
}

/**
 * Warnings about parts of files/appsscript.json the run cannot
 * simulate: libraries without a local `path` in gas.config.js, and
 * advanced services.
 */
export function manifestWarnings(
  config: GasConfig | undefined,
  manifest: ProjectManifest | undefined
): string[] {
  if (config === undefined || manifest === undefined) return [];
  const warnings: string[] = [];
  const local = resolveLibraries(config);
  for (const lib of manifest.dependencies?.libraries ?? []) {
    if (!(lib.userSymbol in local)) {
      warnings.push(
        `Library "${lib.userSymbol}" is in files/${MANIFEST_NAME} but not in gas.config.js, ` +
        `so the run cannot load it and ${lib.userSymbol} is not defined. ` +
        `Add ${lib.userSymbol}: { path: '...' } to the libraries of gas.config.js.`
      );
    }
  }
  const services = (manifest.dependencies?.enabledAdvancedServices ?? [])
    .map((service) => service.userSymbol ?? service.serviceId)
    .filter((name): name is string => typeof name === 'string');
  if (services.length > 0) {
    warnings.push(
      `files/${MANIFEST_NAME} enables advanced services that gas-sim does not simulate: ` +
      `${services.join(', ')}. Code that uses them fails in the run.`
    );
  }
  return warnings;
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

  const manifest = readManifest(config, resolvedDir);
  const warnings = [timeZoneWarning(config, manifest), ...manifestWarnings(config, manifest)];
  for (const warning of warnings) {
    if (warning !== undefined) console.warn(chalk.yellow(`⚠ ${warning}`));
  }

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
