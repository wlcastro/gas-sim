// ============================================================
// Project manifest — the appsscript.json kept in `files/`
// ============================================================
// Projects deployed with clasp often keep a hand-written
// appsscript.json next to their code (clasp `rootDir`). It holds keys
// gas-sim does not manage (`oauthScopes`, `webapp`, `addOns`, ...)
// and may hold the time zone and the libraries too. `gas-sim build`
// uses it as the base of the manifest it writes, and `gas-sim run`
// reads its time zone when gas.config.js has none.
// ============================================================

import fs from 'node:fs';
import path from 'node:path';
import type { GasConfig } from '../types';
import { isValidTimeZone } from './timeZone';

/** Name of the manifest file, in `files/` and in the build. */
export const MANIFEST_NAME = 'appsscript.json';

/** A library entry of `dependencies.libraries` in appsscript.json. */
export interface ManifestLibrary {
  userSymbol: string;
  libraryId: string;
  version: string;
  developmentMode?: boolean;
}

/**
 * An appsscript.json. Only the keys gas-sim reads are typed; every
 * other key is kept as it is.
 */
export interface ProjectManifest {
  timeZone?: string;
  dependencies?: {
    libraries?: ManifestLibrary[];
    enabledAdvancedServices?: Array<{ userSymbol?: string; serviceId?: string; version?: string }>;
    [key: string]: unknown;
  };
  exceptionLogging?: string;
  runtimeVersion?: string;
  [key: string]: unknown;
}

/** Path of the project's appsscript.json, inside `config.files`. */
export function getProjectManifestPath(config: Pick<GasConfig, 'files'>, projectDir: string): string {
  return path.join(path.resolve(projectDir, config.files), MANIFEST_NAME);
}

/**
 * Read `files/appsscript.json`, or return undefined when the project
 * has none. Throws when the file is not valid JSON or its `timeZone`
 * or `dependencies.libraries` cannot be used.
 */
export function loadProjectManifest(
  config: Pick<GasConfig, 'files'>,
  projectDir: string
): ProjectManifest | undefined {
  const manifestPath = getProjectManifestPath(config, projectDir);
  if (!fs.existsSync(manifestPath)) return undefined;

  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch (error: unknown) {
    throw new Error(`[gas-sim] ${manifestPath} is not valid JSON: ${(error as Error).message}`, { cause: error });
  }
  validateManifest(parsed, manifestPath);
  return parsed;
}

function validateManifest(value: unknown, manifestPath: string): asserts value is ProjectManifest {
  const prefix = `[gas-sim] ${manifestPath}`;
  if (!isPlainObject(value)) {
    throw new Error(`${prefix} must hold a JSON object.`);
  }

  if (value.timeZone !== undefined && !isValidTimeZone(value.timeZone)) {
    throw new Error(`${prefix}: "timeZone" must be an IANA time zone, such as 'America/Sao_Paulo'.`);
  }

  if (value.dependencies === undefined) return;
  if (!isPlainObject(value.dependencies)) {
    throw new Error(`${prefix}: "dependencies" must be an object.`);
  }

  const libraries = value.dependencies.libraries;
  if (libraries === undefined) return;
  if (!Array.isArray(libraries)) {
    throw new Error(`${prefix}: "dependencies.libraries" must be an array.`);
  }
  libraries.forEach((lib: unknown, index) => {
    const at = `${prefix}: dependencies.libraries[${index}]`;
    if (!isPlainObject(lib)) throw new Error(`${at} must be an object.`);
    if (typeof lib.userSymbol !== 'string' || lib.userSymbol === '') {
      throw new Error(`${at} needs a "userSymbol".`);
    }
    if (typeof lib.libraryId !== 'string' || lib.libraryId === '') {
      throw new Error(`${at} needs a "libraryId".`);
    }
    if (typeof lib.version !== 'string' && typeof lib.version !== 'number') {
      throw new Error(`${at} needs a "version".`);
    }
    if (lib.developmentMode !== undefined && typeof lib.developmentMode !== 'boolean') {
      throw new Error(`${at}: "developmentMode" must be true or false.`);
    }
  });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
