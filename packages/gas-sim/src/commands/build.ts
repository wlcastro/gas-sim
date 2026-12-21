// ============================================================
// build command — Writes the project as Apps Script files
// ============================================================
// Every .js file of config.files becomes a .gs file with the same
// path (files/utils/date.js → utils/date.gs) and every .html file is
// copied as it is (HtmlService templates), next to an
// appsscript.json built from files/appsscript.json, when the project
// has one, and gas.config.js. The playground is never exported
// (ADR-002, ADR-003).
// ============================================================

import fs from 'node:fs';
import path from 'node:path';
import { paint } from '../style';
import {
  FALLBACK_TIME_ZONE,
  MANIFEST_NAME,
  loadConfig,
  loadProjectManifest,
  listProjectFiles,
  loadUserFiles,
  resolveLibraries,
  resolveScriptTimeZone,
  type GasConfig,
  type ManifestLibrary,
  type ProjectManifest,
} from '@gas-sim/core';

/** Output folder, relative to the project, when --out is not given. */
export const DEFAULT_OUT_DIR = 'dist';

/** Time zone written when gas.config.js has no `timeZone`. */
export { FALLBACK_TIME_ZONE };

/** The appsscript.json that the build writes. */
export interface Manifest extends ProjectManifest {
  timeZone: string;
  dependencies: NonNullable<ProjectManifest['dependencies']>;
}

export type { ManifestLibrary };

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

/** Same library: `developmentMode` false and unset mean the same. */
function sameLibrary(a: ManifestLibrary, b: ManifestLibrary): boolean {
  return a.libraryId === b.libraryId &&
    a.version === b.version &&
    (a.developmentMode ?? false) === (b.developmentMode ?? false);
}

function describeLibrary(lib: ManifestLibrary): string {
  const dev = lib.developmentMode ? ', developmentMode: true' : '';
  return `libraryId ${lib.libraryId}, version ${lib.version}${dev}`;
}

/**
 * Build appsscript.json from the config and, when the project has
 * one, the `files/appsscript.json` it already keeps (`base`).
 *
 * The base keeps every key gas-sim does not manage. gas.config.js
 * adds its `timeZone` and libraries to it, and must agree with it:
 * a different time zone, or a library with the same identifier but
 * another `scriptId`, `version` or `developmentMode`, throws, because
 * either choice could deploy something the developer did not test.
 *
 * Also throws when a library is in neither place with a `scriptId`,
 * because the exported code would fail on its identifier.
 */
export function buildManifest(
  config: GasConfig,
  base?: ProjectManifest
): { manifest: Manifest; warnings: string[] } {
  const warnings: string[] = [];
  // Time zone: the config's, else the base's, else the fallback.
  const resolved = resolveScriptTimeZone(config, base);
  if (resolved.conflict !== undefined) {
    throw new Error(
      `gas.config.js has timeZone '${resolved.conflict.config}' but files/${MANIFEST_NAME} ` +
      `has '${resolved.conflict.manifest}'. Make them the same, or remove one of them.`
    );
  }
  if (resolved.isFallback) {
    const source = base === undefined
      ? 'gas.config.js has no timeZone'
      : `Neither gas.config.js nor files/${MANIFEST_NAME} has a timeZone`;
    warnings.push(
      `${source}, so ${MANIFEST_NAME} uses ${FALLBACK_TIME_ZONE}. ` +
      `Set timeZone, for example 'America/Sao_Paulo'.`
    );
  }

  // Libraries: the base's entries, in their order, then the config's
  // new ones. An entry in both must name the same library.
  const libraries: ManifestLibrary[] = (base?.dependencies?.libraries ?? []).map((lib) => ({
    ...lib,
    version: String(lib.version),
  }));
  const fromConfig = resolveLibraries(config);
  const missing: string[] = [];
  const conflicts: string[] = [];

  for (const [identifier, lib] of Object.entries(fromConfig)) {
    const existing = libraries.find((entry) => entry.userSymbol === identifier);
    if (lib.scriptId === undefined || lib.version === undefined) {
      // Path only: the base must say which published library it is.
      if (existing === undefined) missing.push(identifier);
      continue;
    }
    const entry: ManifestLibrary = {
      userSymbol: identifier,
      libraryId: lib.scriptId,
      version: lib.version,
    };
    if (lib.developmentMode !== undefined) entry.developmentMode = lib.developmentMode;
    if (existing === undefined) {
      libraries.push(entry);
    } else if (!sameLibrary(existing, entry)) {
      conflicts.push(
        `  ${identifier}: gas.config.js has ${describeLibrary(entry)}; ` +
        `files/${MANIFEST_NAME} has ${describeLibrary(existing)}`
      );
    }
  }

  if (conflicts.length > 0) {
    throw new Error(
      `gas.config.js and files/${MANIFEST_NAME} name different libraries:\n` +
      conflicts.join('\n') + '\nMake them the same, or remove one of them.'
    );
  }

  if (missing.length > 0) {
    throw new Error(
      `Library ${missing.map((id) => `"${id}"`).join(', ')} has no scriptId. ` +
      `Apps Script needs the published library to load it. In gas.config.js, write it as\n` +
      `  ${missing[0]}: { path: '...', scriptId: '<script ID>', version: <number or 'stable'> }`
    );
  }

  for (const lib of libraries) {
    if (!(lib.userSymbol in fromConfig)) {
      warnings.push(
        `Library "${lib.userSymbol}" is in files/${MANIFEST_NAME} but not in gas.config.js, ` +
        `so gas-sim run cannot load it. Add ${lib.userSymbol}: { path: '...' } to the libraries of gas.config.js.`
      );
    }
  }

  if (base?.runtimeVersion !== undefined && base.runtimeVersion !== 'V8') {
    warnings.push(
      `files/${MANIFEST_NAME} has runtimeVersion '${base.runtimeVersion}', but gas-sim runs the code as V8.`
    );
  }

  // The base's values win, except the time zone and the libraries
  // resolved above. A project without a base gets the same manifest
  // as before.
  const dependencies = { ...base?.dependencies };
  if (libraries.length > 0) dependencies.libraries = libraries;
  else delete dependencies.libraries;

  const manifest: Manifest = {
    timeZone: resolved.timeZone,
    dependencies,
    exceptionLogging: 'STACKDRIVER',
    runtimeVersion: 'V8',
    ...base,
  };
  manifest.timeZone = resolved.timeZone;
  manifest.dependencies = dependencies;

  return { manifest, warnings };
}

/**
 * Read the project and return the files and manifest of its build:
 * each `.js` file as `.gs`, each `.html` file (HtmlService templates,
 * sidebars, dialogs) as it is, and a warning naming any other file,
 * which Apps Script cannot hold.
 */
export function buildProject(
  projectDir: string,
  config: GasConfig = loadConfig(projectDir)
): BuildResult {
  const { manifest, warnings } = buildManifest(config, loadProjectManifest(config, projectDir));
  const scripts = loadUserFiles(config, projectDir).map((file) => ({
    name: file.name.replace(/\.js$/, '.gs'),
    source: file.source,
  }));

  const filesDir = path.resolve(projectDir, config.files);
  const html: BuildFile[] = [];
  const ignored: string[] = [];
  for (const name of listProjectFiles(config, projectDir)) {
    if (name.endsWith('.js') || name === MANIFEST_NAME) continue;
    if (name.endsWith('.html')) {
      html.push({ name, source: fs.readFileSync(path.join(filesDir, name), 'utf8') });
    } else {
      ignored.push(name);
    }
  }
  if (ignored.length > 0) {
    warnings.push(
      `Left out ${ignored.length} file(s) that are neither .js nor .html: ${ignored.join(', ')}. ` +
      `Apps Script projects only hold scripts, HTML files and ${MANIFEST_NAME}.`
    );
  }

  // Same order as the project: by path, whatever the extension.
  const files = [...scripts, ...html].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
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
      console.warn(paint('yellow', `⚠ ${warning}`));
    }
    console.log(paint('green', `✓ Built ${result.files.length} file(s) to ${path.relative(process.cwd(), outDir) || '.'}`));
    for (const file of result.files) {
      console.log(paint('gray', `  ${file.name}`));
    }
    console.log(paint('gray', `  ${MANIFEST_NAME}`));
  } catch (error: unknown) {
    console.error(paint('red', `✗ ${(error as Error).message}`));
    process.exit(1);
  }
}
