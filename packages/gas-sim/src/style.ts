// ============================================================
// Terminal colors, on top of node:util styleText (no dependency).
// ============================================================

import { styleText } from 'node:util';

/** A styleText format: one modifier/color or several. */
export type Format = Parameters<typeof styleText>[0];

/** Turns text into styled text. */
export type Paint = (text: string) => string;

/**
 * Whether `stream` shows colors. FORCE_COLOR wins, then NO_COLOR and
 * the terminal's own color support (tty.WriteStream#hasColors reads
 * both). A pipe or a file gets no colors.
 */
export function hasColors(stream: NodeJS.WriteStream = process.stdout): boolean {
  const force = process.env.FORCE_COLOR;
  if (force !== undefined && force !== '0' && force !== 'false') return true;
  return stream.isTTY === true && stream.hasColors();
}

/** Style `text` if `stream` shows colors, else return it unchanged. */
export function paint(format: Format, text: string, stream: NodeJS.WriteStream = process.stdout): string {
  return hasColors(stream) ? styleText(format, text, { validateStream: false }) : text;
}

/**
 * A painter that always styles (`enabled`) or never does. `orange` is
 * the 256-color orange (208) the GAS editor uses for warnings, which
 * styleText has no name for.
 */
export function painter(format: Format | 'orange', enabled: boolean): Paint {
  if (!enabled) return (text) => text;
  if (format === 'orange') return (text) => `\x1b[38;5;208m${text}\x1b[39m`;
  return (text) => styleText(format, text, { validateStream: false });
}
