// ============================================================
// formatError — Shows a failed execution like the GAS editor
// ============================================================
// The GAS execution log shows the error and then one line per
// user frame, "myFunction @ Code.gs:2". User scripts run under
// their relative file name (e.g. "Code.js"), so their frames are
// the ones whose file is not an absolute path or a node: module.
// ============================================================

import path from 'node:path';

export interface UserFrame {
  /** Function name, or "(anonymous)". */
  functionName: string;
  /** User file, e.g. "Code.js". */
  file: string;
  line: number;
}

const FRAME = /^\s*at (?:(.+?) \()?(.+?):(\d+):\d+\)?$/;

/** Extract the frames of the user's own scripts from a V8 stack. */
export function userFrames(stack: string | undefined): UserFrame[] {
  const frames: UserFrame[] = [];
  for (const line of (stack ?? '').split('\n')) {
    const match = FRAME.exec(line);
    if (!match) continue;
    const [, fn, file, lineNo] = match;
    if (
      path.isAbsolute(file) ||
      path.win32.isAbsolute(file) ||
      file.startsWith('node:') ||
      file.includes('://')
    ) {
      continue;
    }
    frames.push({
      functionName: fn?.replace(/^new /, '') || '(anonymous)',
      file,
      line: Number(lineNo),
    });
  }
  return frames;
}

/**
 * Format an execution error. When the error comes from user code,
 * show it as GAS does:
 *
 *   ReferenceError: range is not defined
 *       main @ Code.js:2
 *
 * Errors that do not come from user code (config, auth, a missing
 * function) keep the full stack, which is what helps there.
 */
export interface FormattedError {
  /** "ReferenceError: range is not defined" */
  title: string;
  /** User frames, shown as "main @ Code.js:2" */
  frames: UserFrame[];
  /** Raw stack lines, only when no user frame is present */
  details: string[];
}

export function formatError(error: unknown): FormattedError {
  if (!(error instanceof Error)) {
    return { title: `Error: ${String(error)}`, frames: [], details: [] };
  }

  const title = `${error.name}: ${error.message}`;
  const frames = userFrames(error.stack);

  if (frames.length > 0) {
    return { title, frames, details: [] };
  }

  const stackLines = (error.stack ?? '').split('\n');
  const firstFrame = stackLines.findIndex((l) => /^\s*at /.test(l));
  return {
    title,
    frames: [],
    details: firstFrame === -1 ? [] : stackLines.slice(firstFrame).map((l) => l.trim()),
  };
}
