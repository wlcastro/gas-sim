// ============================================================
// ConfigLoader — Loads gas.config.js from user project
// ============================================================

import fs from 'node:fs';
import path from 'node:path';
import type { GasConfig } from '../types';

const CONFIG_FILENAME = 'gas.config.js';

const DEFAULT_CONFIG: GasConfig = {
  files: './files',
  entry: null,
  services: ['SpreadsheetApp'],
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
  };

  // Validate
  if (typeof config.files !== 'string') {
    throw new Error(`[gas-sim] config.files must be a string path`);
  }

  if (!Array.isArray(config.services)) {
    throw new Error(`[gas-sim] config.services must be an array`);
  }

  return config;
}
