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

/** True when `value` is a time zone name that Intl accepts. */
export function isValidTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || value.trim() === '') return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}
