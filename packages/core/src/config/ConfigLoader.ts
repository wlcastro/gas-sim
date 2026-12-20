// ============================================================
// ConfigLoader — Loads gas.config.js from user project
// ============================================================

import fs from 'node:fs';
import path from 'node:path';
import type { GasConfig, LogStyle, ResolvedLibrary } from '../types';

/** Valid values of `logStyle`, the default first. */
export const LOG_STYLES: readonly LogStyle[] = ['box', 'lines', 'bar', 'rail', 'plain'];

const CONFIG_FILENAME = 'gas.config.js';

const DEFAULT_CONFIG: GasConfig = {
  files: './files',
  entry: null,
  services: ['SpreadsheetApp'],
  libraries: {},
};

/**
 * Load and validate gas.config.js from the project directory.
 *
 * @param projectDir - Absolute path to the user's project
 * @returns Validated configuration object
 */
export function loadConfig(projectDir: string): GasConfig {
  const configPath = path.join(projectDir, CONFIG_FILENAME);

  if (!fs.existsSync(configPath)) {
    console.warn(
      `[gas-sim] No ${CONFIG_FILENAME} found in ${projectDir}, using defaults.`
    );
    return { ...DEFAULT_CONFIG };
  }

  // Use require to load .js config (supports module.exports)
  // Clear require cache to always get fresh config
  delete require.cache[require.resolve(configPath)];
  const userConfig = require(configPath);

  // Merge with defaults
  const config: GasConfig = {
    files: userConfig.files ?? DEFAULT_CONFIG.files,
    playground: userConfig.playground ?? undefined,
    entry: userConfig.entry ?? DEFAULT_CONFIG.entry,
    services: userConfig.services ?? DEFAULT_CONFIG.services,
    libraries: userConfig.libraries ?? DEFAULT_CONFIG.libraries,
    activeSpreadsheetId: userConfig.activeSpreadsheetId ?? undefined,
    logStyle: userConfig.logStyle ?? undefined,
    timeZone: userConfig.timeZone ?? undefined,
  };

  // Validate
  if (typeof config.files !== 'string') {
    throw new Error(`[gas-sim] config.files must be a string path`);
  }

  if (config.playground !== undefined &&
      (typeof config.playground !== 'string' || config.playground.trim() === '')) {
    throw new Error(`[gas-sim] config.playground must be a non-empty string path`);
  }

  if (!Array.isArray(config.services)) {
    throw new Error(`[gas-sim] config.services must be an array`);
  }

  if (typeof config.libraries !== 'object' || Array.isArray(config.libraries) || config.libraries === null) {
    throw new Error(`[gas-sim] config.libraries must be an object mapping identifiers to library entries`);
  }

  if (config.activeSpreadsheetId !== undefined && typeof config.activeSpreadsheetId !== 'string') {
    throw new Error(`[gas-sim] config.activeSpreadsheetId must be a string`);
  }

  if (typeof config.activeSpreadsheetId === 'string' && config.activeSpreadsheetId.trim() === '') {
    throw new Error(`[gas-sim] config.activeSpreadsheetId must not be empty`);
  }

  if (config.timeZone !== undefined && !isValidTimeZone(config.timeZone)) {
    throw new Error(
      `[gas-sim] config.timeZone must be an IANA time zone, such as 'America/Sao_Paulo'`
    );
  }

  if (config.logStyle !== undefined && !LOG_STYLES.includes(config.logStyle)) {
    throw new Error(
      `[gas-sim] config.logStyle must be one of: ${LOG_STYLES.join(', ')}`
    );
  }

  // Validate library identifiers are valid JS identifiers
  for (const [identifier, libPath] of Object.entries(config.libraries)) {
    if (!/^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(identifier)) {
      throw new Error(
        `[gas-sim] Invalid library identifier "${identifier}". Must be a valid JavaScript identifier.`
      );
    }
    validateLibraryEntry(identifier, libPath);
  }

  return config;
}

/** True when `value` is a time zone name that Intl accepts. */
function isValidTimeZone(value: unknown): boolean {
  if (typeof value !== 'string' || value.trim() === '') return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** Keys allowed in the object form of a library entry. */
const LIBRARY_KEYS = ['path', 'scriptId', 'version', 'developmentMode'];

/**
 * Check one `libraries` entry: a path string, or an object with `path`
 * and, optionally, the published library's `scriptId`, `version` and
 * `developmentMode`.
 */
function validateLibraryEntry(identifier: string, entry: unknown): void {
  const prefix = `[gas-sim] Library "${identifier}"`;

  if (typeof entry === 'string') return;

  if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
    throw new Error(
      `${prefix} must be a path string or an object with a "path".`
    );
  }

  const lib = entry as Record<string, unknown>;

  for (const key of Object.keys(lib)) {
    if (!LIBRARY_KEYS.includes(key)) {
      throw new Error(
        `${prefix} has an unknown key "${key}". Valid keys: ${LIBRARY_KEYS.join(', ')}.`
      );
    }
  }

  if (typeof lib.path !== 'string' || lib.path.trim() === '') {
    throw new Error(`${prefix}: "path" must be a non-empty string.`);
  }

  if (lib.scriptId !== undefined &&
      (typeof lib.scriptId !== 'string' || lib.scriptId.trim() === '')) {
    throw new Error(`${prefix}: "scriptId" must be a non-empty string.`);
  }

  if (lib.version !== undefined && !isValidLibraryVersion(lib.version)) {
    throw new Error(
      `${prefix}: "version" must be a positive integer or 'stable'.`
    );
  }

  if (lib.developmentMode !== undefined && typeof lib.developmentMode !== 'boolean') {
    throw new Error(`${prefix}: "developmentMode" must be true or false.`);
  }

  if (lib.scriptId !== undefined && lib.version === undefined) {
    throw new Error(
      `${prefix}: "version" is required with "scriptId" (a version number or 'stable').`
    );
  }

  if (lib.scriptId === undefined &&
      (lib.version !== undefined || lib.developmentMode !== undefined)) {
    throw new Error(
      `${prefix}: "version" and "developmentMode" need a "scriptId".`
    );
  }
}

/** A version number (positive integer, as number or string) or 'stable'. */
function isValidLibraryVersion(version: unknown): boolean {
  if (typeof version === 'number') {
    return Number.isInteger(version) && version > 0;
  }
  return typeof version === 'string' &&
    (version === 'stable' || /^[1-9][0-9]*$/.test(version));
}

/**
 * Return every library entry of the config in its object form.
 * A path string becomes `{ path }`, and a numeric `version` becomes a
 * string, as `appsscript.json` writes it. Expects a config that
 * `loadConfig()` has validated.
 */
export function resolveLibraries(
  config: Pick<GasConfig, 'libraries'>
): Record<string, ResolvedLibrary> {
  const resolved: Record<string, ResolvedLibrary> = {};
  for (const [identifier, entry] of Object.entries(config.libraries ?? {})) {
    if (typeof entry === 'string') {
      resolved[identifier] = { path: entry };
      continue;
    }
    const lib: ResolvedLibrary = { path: entry.path };
    if (entry.scriptId !== undefined) lib.scriptId = entry.scriptId;
    if (entry.version !== undefined) lib.version = String(entry.version);
    if (entry.developmentMode !== undefined) lib.developmentMode = entry.developmentMode;
    resolved[identifier] = lib;
  }
  return resolved;
}
