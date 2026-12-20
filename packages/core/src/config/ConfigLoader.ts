// ============================================================
// ConfigLoader — Loads gas.config.js from user project
// ============================================================

import fs from 'node:fs';
import path from 'node:path';
import type { GasConfig, LogStyle } from '../types';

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
    entry: userConfig.entry ?? DEFAULT_CONFIG.entry,
    services: userConfig.services ?? DEFAULT_CONFIG.services,
    libraries: userConfig.libraries ?? DEFAULT_CONFIG.libraries,
    activeSpreadsheetId: userConfig.activeSpreadsheetId ?? undefined,
    logStyle: userConfig.logStyle ?? undefined,
  };

  // Validate
  if (typeof config.files !== 'string') {
    throw new Error(`[gas-sim] config.files must be a string path`);
  }

  if (!Array.isArray(config.services)) {
    throw new Error(`[gas-sim] config.services must be an array`);
  }

  if (typeof config.libraries !== 'object' || Array.isArray(config.libraries) || config.libraries === null) {
    throw new Error(`[gas-sim] config.libraries must be an object mapping identifiers to paths`);
  }

  if (config.activeSpreadsheetId !== undefined && typeof config.activeSpreadsheetId !== 'string') {
    throw new Error(`[gas-sim] config.activeSpreadsheetId must be a string`);
  }

  if (typeof config.activeSpreadsheetId === 'string' && config.activeSpreadsheetId.trim() === '') {
    throw new Error(`[gas-sim] config.activeSpreadsheetId must not be empty`);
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
    if (typeof libPath !== 'string') {
      throw new Error(
        `[gas-sim] Library path for "${identifier}" must be a string.`
      );
    }
  }

  return config;
}
