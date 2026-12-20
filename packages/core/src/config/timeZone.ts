// ============================================================
// Script time zone — the `timeZone` of gas.config.js
// ============================================================
// `gas-sim run` and `gas-sim build` resolve the project's time zone
// the same way, so both see the same zone when the config has none.
// ============================================================

import type { GasConfig } from '../types';

/** Time zone used when gas.config.js has no `timeZone`. */
export const FALLBACK_TIME_ZONE = 'Etc/GMT';

/** The project's time zone, and whether it came from the fallback. */
export interface ScriptTimeZone {
  timeZone: string;
  isFallback: boolean;
}

/**
 * Resolve the project's time zone: `config.timeZone`, or
 * {@link FALLBACK_TIME_ZONE} when it is not set. Callers decide how to
 * warn about the fallback.
 */
export function resolveScriptTimeZone(config: Pick<GasConfig, 'timeZone'>): ScriptTimeZone {
  if (config.timeZone === undefined) {
    return { timeZone: FALLBACK_TIME_ZONE, isFallback: true };
  }
  return { timeZone: config.timeZone, isFallback: false };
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
