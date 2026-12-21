// ============================================================
// Script time zone — the `timeZone` of gas.config.js
// ============================================================
// `gas-sim run` and `gas-sim build` resolve the project's time zone
// the same way: gas.config.js first, then files/appsscript.json, then
// one fallback, so both always see the same zone.
// ============================================================

import type { GasConfig } from '../types';

/** Time zone used when gas.config.js has no `timeZone`. */
export const FALLBACK_TIME_ZONE = 'Etc/GMT';

/** Where the project's time zone came from. */
export type TimeZoneSource = 'config' | 'manifest' | 'fallback';

/** The project's time zone, and where it came from. */
export interface ScriptTimeZone {
  timeZone: string;
  isFallback: boolean;
  source: TimeZoneSource;
  /**
   * Set when gas.config.js and `files/appsscript.json` both name a
   * time zone and they differ. `timeZone` is then the config's.
   */
  conflict?: { config: string; manifest: string };
}

/**
 * Resolve the project's time zone: `config.timeZone`, then the
 * `timeZone` of `files/appsscript.json`, then
 * {@link FALLBACK_TIME_ZONE}. Callers decide how to warn about the
 * fallback and how to treat a conflict.
 */
export function resolveScriptTimeZone(
  config: Pick<GasConfig, 'timeZone'>,
  manifest?: { timeZone?: string }
): ScriptTimeZone {
  const fromManifest = manifest?.timeZone;
  if (config.timeZone !== undefined) {
    const resolved: ScriptTimeZone = { timeZone: config.timeZone, isFallback: false, source: 'config' };
    if (fromManifest !== undefined && fromManifest !== config.timeZone) {
      resolved.conflict = { config: config.timeZone, manifest: fromManifest };
    }
    return resolved;
  }
  if (fromManifest !== undefined) {
    return { timeZone: fromManifest, isFallback: false, source: 'manifest' };
  }
  return { timeZone: FALLBACK_TIME_ZONE, isFallback: true, source: 'fallback' };
}

/**
 * True when `value` is an IANA time zone name that Intl accepts, such
 * as `America/Sao_Paulo`, `UTC` or `Etc/GMT+3`.
 *
 * Intl also accepts offsets (`+03:00`) and names in any case
 * (`america/sao_paulo`), but Node's `TZ`, which the run uses, falls
 * back to UTC on both without a word. So each part of the name must
 * start with an uppercase letter, as every IANA name does.
 */
export function isValidTimeZone(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (!value.split('/').every((part) => /^[A-Z]/.test(part))) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/**
 * Offset of the IANA zone `timeZone` from UTC at `instant`, in minutes
 * east, as Intl computes it. Works for any year, including years
 * before 100 and BC ones.
 */
export function intlOffsetMinutes(timeZone: string, instant: number): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    era: 'short',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(new Date(instant));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const yearOfEra = Number(get('year'));
  const year = get('era').startsWith('B') ? 1 - yearOfEra : yearOfEra;
  const local = new Date(0);
  local.setUTCFullYear(year, Number(get('month')) - 1, Number(get('day')));
  local.setUTCHours(Number(get('hour')), Number(get('minute')), Number(get('second')), 0);
  const instantSeconds = instant - (((instant % 1000) + 1000) % 1000);
  return Math.round((local.getTime() - instantSeconds) / 60_000);
}
