// ============================================================
// executionLog — Draws a run like the GAS "Execution log"
// ============================================================
// Every style shares the same columns (time, level, message) and
// the same colors per level; a style only changes the frame drawn
// around the entries:
//
//   box    full box around every entry (default)
//   lines  horizontal separators only
//   bar    colored bar on Notice, Warning and Error lines
//   rail   vertical rail with one marker per entry
//   plain  no box, no color, one entry per line (for files and CI)
//
// Long messages are wrapped to the terminal width, except in
// `plain`, where a message stays on one line so that it can be
// copied and searched whole.
// ============================================================

import { painter } from '../style';
import { LOG_STYLES, type LogStyle } from '@gas-sim/core';
import type { UserFrame } from './formatError';

export type ViewLevel = 'Notice' | 'Info' | 'Warning' | 'Error';

export interface ViewEntry {
  time: Date;
  level: ViewLevel;
  message: string;
  /** User frames of an error, drawn as "main @ Code.js:2" */
  frames?: UserFrame[];
  /** Extra lines drawn dimmed under the message (e.g. a raw stack) */
  details?: string[];
}

export interface RenderOptions {
  style: LogStyle;
  /** Use ANSI colors. Ignored by `plain`, which never has color. */
  color: boolean;
  /** Terminal width in columns. */
  width: number;
  /** Header of the run, e.g. "gas-sim run main". */
  title: string;
  /** Lines after the log, e.g. the return value and the timing. */
  summary: SummaryLine[];
}

export interface SummaryLine {
  text: string;
  tone: 'success' | 'failure' | 'muted';
}

/** Widest a framed log gets, so that short logs do not stretch. */
export const MAX_WIDTH = 110;

// ---------- choosing the style ----------

export interface StyleSources {
  /** `--log-style` flag */
  flag?: string;
  /** `GAS_SIM_LOG_STYLE` environment variable */
  env?: string;
  /** `logStyle` in gas.config.js (already validated by core) */
  config?: LogStyle;
  /** Whether stdout is a terminal */
  isTTY: boolean;
}

function parseStyle(value: string, source: string): LogStyle {
  const style = value.trim().toLowerCase() as LogStyle;
  if (!LOG_STYLES.includes(style)) {
    throw new Error(
      `Invalid log style "${value}" in ${source}. Use one of: ${LOG_STYLES.join(', ')}.`,
    );
  }
  return style;
}

/**
 * Pick the log style: flag, then environment variable, then `plain`
 * when stdout is not a terminal, then gas.config.js, then `box`.
 */
export function resolveLogStyle(sources: StyleSources): LogStyle {
  if (sources.flag) return parseStyle(sources.flag, '--log-style');
  if (sources.env) return parseStyle(sources.env, 'GAS_SIM_LOG_STYLE');
  if (!sources.isTTY) return 'plain';
  return sources.config ?? 'box';
}

// ---------- visible width and wrapping ----------

// Built from a string: a control character in a regex literal trips lint.
const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');
const segmenter = new Intl.Segmenter();
// Emoji and East Asian wide characters take two columns.
const WIDE =
  /\p{Extended_Pictographic}|[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]/u;

function graphemes(text: string): string[] {
  return Array.from(segmenter.segment(text), (s) => s.segment);
}

/** Columns that `text` takes in a terminal, ignoring ANSI codes. */
export function visibleWidth(text: string): number {
  let width = 0;
  for (const g of graphemes(text.replace(ANSI, ''))) {
    width += WIDE.test(g) ? 2 : 1;
  }
  return width;
}

function padEnd(text: string, width: number): string {
  return text + ' '.repeat(Math.max(0, width - visibleWidth(text)));
}

/** Wrap plain text at word boundaries to lines of at most `max` columns. */
export function wrapText(text: string, max: number): string[] {
  const out: string[] = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(' ')) {
      const candidate = line ? `${line} ${word}` : word;
      if (visibleWidth(candidate) <= max) {
        line = candidate;
        continue;
      }
      if (line) out.push(line);
      line = word;
      // A word longer than the line is cut where it no longer fits.
      while (visibleWidth(line) > max) {
        let head = '';
        for (const g of graphemes(line)) {
          if (visibleWidth(head + g) > max) break;
          head += g;
        }
        out.push(head);
        line = line.slice(head.length);
      }
    }
    out.push(line);
  }
  return out;
}

// ---------- rendering ----------

const TIME_W = 8;
const LEVEL_W = 7; // "Warning"
const GAP = '  ';
const PREFIX_W = TIME_W + GAP.length + LEVEL_W + GAP.length;
const INDENT = ' '.repeat(PREFIX_W);

/** "22:40:02", in the local time zone like the GAS editor. */
export function formatTime(time: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(time.getHours())}:${two(time.getMinutes())}:${two(time.getSeconds())}`;
}

function palette(color: boolean) {
  const plain = (s: string) => s;
  const c = {
    blue: painter('blue', color),
    red: painter('red', color),
    green: painter('green', color),
    gray: painter('gray', color),
    bold: painter('bold', color),
    orange: painter('orange', color),
    link: painter(['underline', 'blueBright'], color),
  };
  return {
    c,
    text: {
      Notice: c.blue,
      Info: plain,
      Warning: c.orange,
      Error: c.red,
    } as Record<ViewLevel, (s: string) => string>,
    marker: {
      Notice: c.blue,
      Info: c.gray,
      Warning: c.orange,
      Error: c.red,
    } as Record<ViewLevel, (s: string) => string>,
  };
}

type Palette = ReturnType<typeof palette>;

/** Lines of one entry, colored, with the message wrapped to `messageWidth`. */
function entryLines(entry: ViewEntry, messageWidth: number, p: Palette, wrap: boolean): string[] {
  const color = p.text[entry.level];
  const message = wrap ? wrapText(entry.message, messageWidth) : entry.message.split('\n');
  const lines = message.map((m, i) =>
    i === 0
      ? `${color(formatTime(entry.time))}${GAP}${color(padEnd(entry.level, LEVEL_W))}${GAP}${color(m)}`
      : INDENT + color(m),
  );
  for (const f of entry.frames ?? []) {
    const at = wrap ? '  @  ' : ' @ ';
    lines.push(INDENT + f.functionName + at + p.c.link(`${f.file}:${f.line}`));
  }
  for (const d of entry.details ?? []) {
    const parts = wrap ? wrapText(d, messageWidth) : [d];
    lines.push(...parts.map((part) => INDENT + p.c.gray(part)));
  }
  return lines;
}

function renderBox(entries: ViewEntry[], o: RenderOptions, p: Palette): string[] {
  const inner = o.width - 4;
  const g = p.c.gray;
  const out = [g('┌' + '─'.repeat(inner + 2) + '┐')];
  entries.forEach((entry, i) => {
    for (const line of entryLines(entry, inner - PREFIX_W, p, true)) {
      out.push(g('│ ') + padEnd(line, inner) + g(' │'));
    }
    const last = i === entries.length - 1;
    out.push(g((last ? '└' : '├') + '─'.repeat(inner + 2) + (last ? '┘' : '┤')));
  });
  return out;
}

function renderLines(entries: ViewEntry[], o: RenderOptions, p: Palette): string[] {
  const separator = ' ' + p.c.gray('─'.repeat(o.width - 2));
  const out: string[] = [];
  entries.forEach((entry, i) => {
    out.push(...entryLines(entry, o.width - 2 - PREFIX_W, p, true).map((l) => ' ' + l));
    if (i < entries.length - 1) out.push(separator);
  });
  return out;
}

function renderBar(entries: ViewEntry[], o: RenderOptions, p: Palette): string[] {
  const out: string[] = [];
  for (const entry of entries) {
    const bar = entry.level === 'Info' ? ' ' : p.marker[entry.level]('▌');
    out.push(...entryLines(entry, o.width - 3 - PREFIX_W, p, true).map((l) => `${bar} ${l}`));
  }
  return out;
}

function renderRail(entries: ViewEntry[], o: RenderOptions, p: Palette): string[] {
  const g = p.c.gray;
  const out = [g('┌  ') + p.c.bold(o.title), g('│')];
  for (const entry of entries) {
    const [first, ...rest] = entryLines(entry, o.width - 3 - PREFIX_W, p, true);
    out.push(p.marker[entry.level]('◇') + '  ' + first);
    out.push(...rest.map((l) => g('│') + '  ' + l));
  }
  const summary = o.summary.length > 0 ? o.summary.map((l) => tone(l, p)) : [''];
  summary.forEach((line, i) => {
    out.push((i === summary.length - 1 ? g('└') : g('│')) + '  ' + line);
  });
  return out;
}

function tone(line: SummaryLine, p: Palette): string {
  if (line.tone === 'success') return p.c.green(line.text);
  if (line.tone === 'failure') return p.c.red(line.text);
  return p.c.gray(line.text);
}

function renderPlain(entries: ViewEntry[], p: Palette): string[] {
  return entries.flatMap((entry) => entryLines(entry, Infinity, p, false));
}

/**
 * Draw the whole run: title, entries and summary, as one string.
 */
export function renderExecutionLog(entries: ViewEntry[], options: RenderOptions): string {
  const o = { ...options, width: Math.min(Math.max(options.width, 60), MAX_WIDTH) };
  const p = palette(o.style !== 'plain' && o.color);
  const summary = o.summary.map((line) => ' ' + tone(line, p));

  switch (o.style) {
    case 'rail':
      return renderRail(entries, o, p).join('\n');
    case 'plain':
      return [o.title, '', ...renderPlain(entries, p), '', ...o.summary.map((l) => l.text)].join('\n');
    default: {
      const body =
        o.style === 'lines' ? renderLines(entries, o, p)
        : o.style === 'bar' ? renderBar(entries, o, p)
        : renderBox(entries, o, p);
      return [' ' + p.c.bold(o.title), '', ...body, '', ...summary].join('\n');
    }
  }
}
