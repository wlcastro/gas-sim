// ============================================================
// formatDate — Java SimpleDateFormat, in English
// ============================================================
// GAS FIDELITY: Utilities.formatDate formats with Java's
// SimpleDateFormat and always in English, whatever the user's locale.
// The calendar is Gregorian with US weeks (Sunday first, week 1 holds
// January 1st). Dates before 1582-10-15 use the proleptic Gregorian
// calendar here, while Java switches to the Julian one: a documented
// limitation.
// ============================================================

import { getJavaTimeZone, zoneDisplayName, zoneStateAt, type JavaTimeZone } from './javaTimeZone';

/** Pattern letters SimpleDateFormat knows. Any other ASCII letter is an error. */
const PATTERN_LETTERS = 'GyMdkHmsSEDFwWahKzZYuXL';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
  'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** A piece of a compiled pattern: a field and its count, or literal text. */
export type PatternToken = { letter: string; count: number } | { literal: string };

/** Thrown for a pattern SimpleDateFormat would reject. */
export class InvalidPatternError extends Error {}

/** SimpleDateFormat.compile: split a pattern into fields and literals. */
export function compilePattern(pattern: string): PatternToken[] {
  const tokens: PatternToken[] = [];
  let literal = '';
  let i = 0;
  const flushLiteral = () => {
    if (literal !== '') tokens.push({ literal });
    literal = '';
  };
  while (i < pattern.length) {
    const c = pattern[i];
    if (c === "'") {
      if (pattern[i + 1] === "'") {
        literal += "'";
        i += 2;
        continue;
      }
      // Quoted text runs to the next lone quote; '' inside is a quote.
      i++;
      for (;;) {
        if (i >= pattern.length) throw new InvalidPatternError('Unterminated quote');
        if (pattern[i] === "'") {
          if (pattern[i + 1] === "'") {
            literal += "'";
            i += 2;
            continue;
          }
          i++;
          break;
        }
        literal += pattern[i++];
      }
      continue;
    }
    if (/[a-zA-Z]/.test(c)) {
      if (!PATTERN_LETTERS.includes(c)) {
        throw new InvalidPatternError(`Illegal pattern character '${c}'`);
      }
      let count = 1;
      while (pattern[i + count] === c) count++;
      if (c === 'X' && count > 3) {
        throw new InvalidPatternError(`invalid ISO 8601 format: length=${count}`);
      }
      flushLiteral();
      tokens.push({ letter: c, count });
      i += count;
      continue;
    }
    literal += c;
    i++;
  }
  flushLiteral();
  return tokens;
}

/** Calendar fields of one instant in one zone. */
interface Fields {
  /** Proleptic Gregorian year: 0 is 1 BC. */
  year: number;
  month: number; // 0-11
  day: number; // 1-31
  weekday: number; // 0 = Sunday
  dayOfYear: number; // 1-366
  hour: number; // 0-23
  minute: number;
  second: number;
  millisecond: number;
  weekOfYear: number;
  weekYear: number;
  weekOfMonth: number;
}

function utcDate(year: number, month: number, day: number): Date {
  const d = new Date(0);
  d.setUTCFullYear(year, month, day);
  return d;
}

const DAY_MS = 86_400_000;

function fieldsOf(local: Date): Fields {
  const year = local.getUTCFullYear();
  const month = local.getUTCMonth();
  const day = local.getUTCDate();
  const weekday = local.getUTCDay();
  const startOfDay = utcDate(year, month, day).getTime();
  const dayOfYear = Math.round((startOfDay - utcDate(year, 0, 1).getTime()) / DAY_MS) + 1;

  // US weeks: Sunday first, minimal days 1. The week holding next
  // January 1st is week 1 of the next year.
  const nextJan1 = utcDate(year + 1, 0, 1);
  const weekStart = startOfDay - weekday * DAY_MS;
  let weekOfYear: number;
  let weekYear: number;
  if (weekStart + 6 * DAY_MS >= nextJan1.getTime()) {
    weekOfYear = 1;
    weekYear = year + 1;
  } else {
    const jan1Weekday = utcDate(year, 0, 1).getUTCDay();
    weekOfYear = Math.floor((dayOfYear - 1 + jan1Weekday) / 7) + 1;
    weekYear = year;
  }
  const firstOfMonthWeekday = utcDate(year, month, 1).getUTCDay();
  const weekOfMonth = Math.floor((day - 1 + firstOfMonthWeekday) / 7) + 1;

  return {
    year,
    month,
    day,
    weekday,
    dayOfYear,
    hour: local.getUTCHours(),
    minute: local.getUTCMinutes(),
    second: local.getUTCSeconds(),
    millisecond: local.getUTCMilliseconds(),
    weekOfYear,
    weekYear,
    weekOfMonth,
  };
}

/** SimpleDateFormat.zeroPaddingNumber: at least `min` digits, at most `max`. */
function pad(value: number, min: number, max = Infinity): string {
  let s = String(Math.abs(value));
  if (s.length > max) s = s.slice(s.length - max);
  return s.padStart(min, '0');
}

function yearField(value: number, count: number): string {
  return count === 2 ? pad(value, 2, 2) : pad(value, count);
}

function offsetField(letter: 'Z' | 'X', count: number, offset: number): string {
  const sign = offset < 0 ? '-' : '+';
  const abs = Math.abs(offset);
  const hh = pad(Math.floor(abs / 60), 2);
  const mm = pad(abs % 60, 2);
  if (letter === 'Z') return `${sign}${hh}${mm}`;
  if (offset === 0) return 'Z';
  if (count === 1) return `${sign}${hh}`;
  return count === 2 ? `${sign}${hh}${mm}` : `${sign}${hh}:${mm}`;
}

function formatField(
  letter: string,
  count: number,
  f: Fields,
  zone: JavaTimeZone,
  state: ReturnType<typeof zoneStateAt>
): string {
  const yearOfEra = f.year > 0 ? f.year : 1 - f.year;
  switch (letter) {
    case 'G':
      return f.year > 0 ? 'AD' : 'BC';
    case 'y':
      return yearField(yearOfEra, count);
    case 'Y':
      return yearField(f.weekYear > 0 ? f.weekYear : 1 - f.weekYear, count);
    case 'M':
    case 'L':
      if (count >= 4) return MONTHS[f.month];
      if (count === 3) return MONTHS[f.month].slice(0, 3);
      return pad(f.month + 1, count);
    case 'E':
      return count >= 4 ? WEEKDAYS[f.weekday] : WEEKDAYS[f.weekday].slice(0, 3);
    case 'u':
      return pad(f.weekday === 0 ? 7 : f.weekday, count);
    case 'd':
      return pad(f.day, count);
    case 'D':
      return pad(f.dayOfYear, count);
    case 'F':
      return pad(Math.floor((f.day - 1) / 7) + 1, count);
    case 'w':
      return pad(f.weekOfYear, count);
    case 'W':
      return pad(f.weekOfMonth, count);
    case 'a':
      return f.hour < 12 ? 'AM' : 'PM';
    case 'H':
      return pad(f.hour, count);
    case 'k':
      return pad(f.hour === 0 ? 24 : f.hour, count);
    case 'K':
      return pad(f.hour % 12, count);
    case 'h':
      return pad(f.hour % 12 === 0 ? 12 : f.hour % 12, count);
    case 'm':
      return pad(f.minute, count);
    case 's':
      return pad(f.second, count);
    case 'S':
      return pad(f.millisecond, count);
    case 'z':
      return zoneDisplayName(zone, state, count >= 4);
    case 'Z':
      return offsetField('Z', count, state.offset);
    case 'X':
      return offsetField('X', count, state.offset);
    default:
      throw new InvalidPatternError(`Illegal pattern character '${letter}'`);
  }
}

/**
 * Format `instant` (milliseconds since the epoch) in the Java zone
 * `timeZoneId` with the SimpleDateFormat `pattern`, in English.
 *
 * @throws InvalidPatternError when SimpleDateFormat would reject the pattern
 */
export function formatJavaDate(instant: number, timeZoneId: string, pattern: string): string {
  const tokens = compilePattern(pattern);
  const zone = getJavaTimeZone(timeZoneId);
  const state = zoneStateAt(zone, instant);
  const fields = fieldsOf(new Date(instant + state.offset * 60_000));
  return tokens
    .map((t) => ('literal' in t ? t.literal : formatField(t.letter, t.count, fields, zone, state)))
    .join('');
}
