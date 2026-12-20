// ============================================================
// Java time zones — what java.util.TimeZone does with a zone ID
// ============================================================
// GAS FIDELITY: Utilities.formatDate runs on Java. Its `timeZone`
// argument goes through TimeZone.getTimeZone(), which:
//   - knows the tzdb IDs and links, case-sensitively, plus Java's
//     legacy three-letter IDs (EST = fixed -05:00, PST, IST...);
//   - accepts custom IDs such as GMT-3, GMT-03:00 or GMT+0530;
//   - falls back to GMT, without a word, for anything else.
// The names `z` and `zzzz` print come from JAVA_ZONE_NAMES, generated
// from the JDK's own data by scripts/generate-java-time-zones.mjs.
// Offsets come from Intl, using the IANA zone that holds the rules.
// ============================================================

import { intlOffsetMinutes } from '../../config/timeZone';
import { JAVA_ZONES, JAVA_ZONE_NAMES } from './javaTimeZoneData';

/** A zone as java.util.TimeZone resolves it. */
export interface JavaTimeZone {
  /** The ID Java keeps for the zone, such as `GMT-03:00` for `GMT-3`. */
  id: string;
  /** IANA zone used for the offsets, or null for a fixed offset. */
  ianaZone: string | null;
  /** Offset from UTC in minutes east, when the zone is a fixed offset. */
  fixedOffset: number;
  /** [standard long, standard short, daylight long, daylight short], or null. */
  names: readonly [string, string, string, string] | null;
}

const GMT: JavaTimeZone = {
  id: 'GMT',
  ianaZone: null,
  fixedOffset: 0,
  names: JAVA_ZONE_NAMES[JAVA_ZONES.GMT[1]],
};

/** Java's ZoneInfoFile.toCustomID: `GMT+05:30`. */
export function toCustomId(offsetMinutes: number): string {
  const sign = offsetMinutes < 0 ? '-' : '+';
  const abs = Math.abs(offsetMinutes);
  const hh = String(Math.floor(abs / 60)).padStart(2, '0');
  const mm = String(abs % 60).padStart(2, '0');
  return `GMT${sign}${hh}:${mm}`;
}

/**
 * TimeZone.parseCustomTimeZone: `GMT` and a sign, then `h`, `hh`,
 * `hhmm`, `h:mm`, `hh:mm` or `hh:mm:ss`. Returns null when `id` is not
 * a custom ID.
 */
function parseCustomTimeZone(id: string): JavaTimeZone | null {
  const m = /^GMT([+-])(?:(\d{1,2})|(\d{3,4})|(\d{1,2}):(\d{2})(?::(\d{2}))?)$/.exec(id);
  if (!m) return null;
  const [, sign, h, hhmm, hColon, mColon, seconds] = m;
  let hours: number;
  let minutes: number;
  if (h !== undefined) {
    hours = Number(h);
    minutes = 0;
  } else if (hhmm !== undefined) {
    hours = Math.floor(Number(hhmm) / 100);
    minutes = Number(hhmm) % 100;
  } else {
    hours = Number(hColon);
    minutes = Number(mColon);
  }
  if (hours > 23 || minutes > 59 || Number(seconds ?? 0) > 59) return null;
  const total = hours * 60 + minutes;
  if (total === 0 && seconds === undefined) {
    // Java keeps the GMT zone under the ID GMT+00:00 or GMT-00:00.
    return { ...GMT, id: `GMT${sign}00:00`, names: null };
  }
  const offset = sign === '-' ? -total : total;
  return { id: toCustomId(offset), ianaZone: null, fixedOffset: offset, names: null };
}

/** java.util.TimeZone.getTimeZone(id): never fails, falls back to GMT. */
export function getJavaTimeZone(id: string): JavaTimeZone {
  if (Object.prototype.hasOwnProperty.call(JAVA_ZONES, id)) {
    const [ianaZone, namesIndex] = JAVA_ZONES[id];
    return { id, ianaZone, fixedOffset: 0, names: JAVA_ZONE_NAMES[namesIndex] };
  }
  return parseCustomTimeZone(id) ?? GMT;
}

// ------------------------------------------------------------ offsets

/** True when Intl knows the IANA zone. */
export function isIntlTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

/** Offset and daylight saving of a Java zone at one instant. */
export interface ZoneState {
  /** Offset from UTC in minutes east, daylight saving included. */
  offset: number;
  /** True when daylight saving is in effect (Java's DST_OFFSET != 0). */
  daylight: boolean;
}

/**
 * Offset of `zone` at `instant`, and whether it is daylight time.
 *
 * Intl gives only the total offset, so daylight time is read as an
 * offset above the lower of the year's January and July offsets. That
 * matches Java except in a zone that changed its standard offset during
 * that year.
 */
export function zoneStateAt(zone: JavaTimeZone, instant: number): ZoneState {
  if (zone.ianaZone === null) {
    return { offset: zone.fixedOffset, daylight: false };
  }
  const offset = intlOffsetMinutes(zone.ianaZone, instant);
  const year = new Date(instant + offset * 60_000).getUTCFullYear();
  const jan = new Date(0);
  jan.setUTCFullYear(year, 0, 1);
  const jul = new Date(0);
  jul.setUTCFullYear(year, 6, 1);
  const standard = Math.min(
    intlOffsetMinutes(zone.ianaZone, jan.getTime()),
    intlOffsetMinutes(zone.ianaZone, jul.getTime())
  );
  return { offset, daylight: offset > standard };
}

/**
 * The zone's display name, as TimeZone.getDisplayName(daylight, style,
 * Locale.ENGLISH) gives it: `z` uses the short style, `zzzz` the long.
 */
export function zoneDisplayName(zone: JavaTimeZone, state: ZoneState, long: boolean): string {
  if (zone.names === null) return zone.id;
  const name = zone.names[(state.daylight ? 2 : 0) + (long ? 0 : 1)];
  // Java computes this form from the zone's current rules; gas-sim uses
  // the offset at the instant, which only differs for old dates in a
  // zone whose standard offset has since changed.
  return name === '' ? toCustomId(state.offset) : name;
}
