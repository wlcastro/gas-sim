// ============================================================
// build command — Writes the project as Apps Script files
// ============================================================
// Every .js file of config.files becomes a .gs file with the same
// path (files/utils/date.js → utils/date.gs), next to an
// appsscript.json built from gas.config.js. The playground is never
// exported (ADR-002, ADR-003).
// ============================================================

import fs from 'node:fs';
import path from 'node:path';
import chalk from 'chalk';
import {
  FALLBACK_TIME_ZONE,
  loadConfig,
  loadUserFiles,
  resolveLibraries,
  resolveScriptTimeZone,
  type GasConfig,
} from '@gas-sim/core';

/** Output folder, relative to the project, when --out is not given. */
export const DEFAULT_OUT_DIR = 'dist';

/** Time zone written when gas.config.js has no `timeZone`. */
export { FALLBACK_TIME_ZONE };

const MANIFEST_NAME = 'appsscript.json';

/** A library entry of `dependencies.libraries` in appsscript.json. */
export interface ManifestLibrary {
  userSymbol: string;
  libraryId: string;
  version: string;
  developmentMode?: boolean;
}

/** The appsscript.json that the build writes. */
export interface Manifest {
  timeZone: string;
  dependencies: { libraries?: ManifestLibrary[] };
  exceptionLogging: 'STACKDRIVER';
  runtimeVersion: 'V8';
}

/** One file of the build, named by its path in the output folder. */
export interface BuildFile {
  name: string;
  source: string;
}

export interface BuildResult {
  files: BuildFile[];
  manifest: Manifest;
  warnings: string[];
}

/**
 * Build appsscript.json from the config. Throws when a library has no
 * `scriptId`, because the exported code would fail on its identifier.
 */
export function buildManifest(config: GasConfig): { manifest: Manifest; warnings: string[] } {
  const warnings: string[] = [];
  const libraries: ManifestLibrary[] = [];
  const missing: string[] = [];

  for (const [identifier, lib] of Object.entries(resolveLibraries(config))) {
    if (lib.scriptId === undefined || lib.version === undefined) {
      missing.push(identifier);
      continue;
    }
    const entry: ManifestLibrary = {
      userSymbol: identifier,
      libraryId: lib.scriptId,
      version: lib.version,
    };
    if (lib.developmentMode !== undefined) entry.developmentMode = lib.developmentMode;
    libraries.push(entry);
  }

  if (missing.length > 0) {
    throw new Error(
      `Library ${missing.map((id) => `"${id}"`).join(', ')} has no scriptId. ` +
      `Apps Script needs the published library to load it. In gas.config.js, write it as\n` +
      `  ${missing[0]}: { path: '...', scriptId: '<script ID>', version: <number or 'stable'> }`
    );
  }

  const { timeZone, isFallback } = resolveScriptTimeZone(config);
  if (isFallback) {
    warnings.push(
      `gas.config.js has no timeZone, so appsscript.json uses ${FALLBACK_TIME_ZONE}. ` +
      `Set timeZone, for example 'America/Sao_Paulo'.`
    );
  }

  return {
    manifest: {
      timeZone,
      dependencies: libraries.length > 0 ? { libraries } : {},
      exceptionLogging: 'STACKDRIVER',
      runtimeVersion: 'V8',
    },
    warnings,
  };
}

/** Read the project and return the files and manifest of its build. */
export function buildProject(
  projectDir: string,
  config: GasConfig = loadConfig(projectDir)
): BuildResult {
  const { manifest, warnings } = buildManifest(config);
  const files = loadUserFiles(config, projectDir).map((file) => ({
    name: file.name.replace(/\.js$/, '.gs'),
    source: file.source,
  }));
  return { files, manifest, warnings };
}

/** True when `child` is `parent` or inside it. */
function isInside(child: string, parent: string): boolean {
  const relative = path.relative(parent, child);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

/**
 * Check that writing the build to `outDir` cannot touch the project's
 * own files, and that an existing `outDir` is an earlier build.
 */
export function checkOutDir(outDir: string, projectDir: string, config: GasConfig): void {
  if (isInside(projectDir, outDir)) {
    throw new Error(`The output folder must not be the project folder or contain it: ${outDir}`);
  }

  const sources = [path.resolve(projectDir, config.files)];
  if (config.playground !== undefined) sources.push(path.resolve(projectDir, config.playground));
  for (const source of sources) {
    if (isInside(outDir, source) || isInside(source, outDir)) {
      throw new Error(
        `The output folder must not overlap the source folder ${source}: ${outDir}`
      );
    }
  }

  if (!fs.existsSync(outDir)) return;
  if (!fs.statSync(outDir).isDirectory()) {
    throw new Error(`The output path exists and is not a folder: ${outDir}`);
  }
  const entries = fs.readdirSync(outDir);
  if (entries.length > 0 && !entries.includes(MANIFEST_NAME)) {
    throw new Error(
      `The output folder is not empty and holds no earlier build (${MANIFEST_NAME}), ` +
      `so it is left alone: ${outDir}`
    );
  }
}

/** Replace `outDir` with the build. */
export function writeBuild(outDir: string, result: BuildResult): void {
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  for (const file of result.files) {
    const target = path.join(outDir, file.name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, file.source);
  }
  fs.writeFileSync(
    path.join(outDir, MANIFEST_NAME),
    JSON.stringify(result.manifest, null, 2) + '\n'
  );
}

export interface BuildOptions {
  /** Value of --out: the output folder, relative to the project. */
  out?: string;
}

export async function buildCommand(projectDir: string, options: BuildOptions = {}): Promise<void> {
  const resolvedDir = path.resolve(projectDir);
  try {
    const config = loadConfig(resolvedDir);
    const outDir = path.resolve(resolvedDir, options.out ?? DEFAULT_OUT_DIR);
    checkOutDir(outDir, resolvedDir, config);

    const result = buildProject(resolvedDir, config);
    writeBuild(outDir, result);

    for (const warning of result.warnings) {
      console.warn(chalk.yellow(`⚠ ${warning}`));
    }
    console.log(chalk.green(`✓ Built ${result.files.length} file(s) to ${path.relative(process.cwd(), outDir) || '.'}`));
    for (const file of result.files) {
      console.log(chalk.gray(`  ${file.name}`));
    }
    console.log(chalk.gray(`  ${MANIFEST_NAME}`));
  } catch (error: unknown) {
    console.error(chalk.red(`✗ ${(error as Error).message}`));
    process.exit(1);
  }
}
