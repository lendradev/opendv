// Values of the OpenDV formula language.
//
// The language has six types: number, string, boolean, date, duration and
// blank. BLANK is a value in its own right, not a null pointer and not an
// empty string: it means "no value here". The distinction matters because a
// blank sum is not a zero sum, and a blank string is not an empty string.

import { dateFromDays, daysSinceEpoch } from './calendar';

export interface BlankValue {
  readonly kind: 'blank';
}

export interface DateValue {
  readonly kind: 'date';
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

export interface DurationValue {
  readonly kind: 'duration';
  readonly days: number;
  readonly hours: number;
  readonly minutes: number;
}

export type Value = number | string | boolean | BlankValue | DateValue | DurationValue;

export const BLANK: BlankValue = Object.freeze({ kind: 'blank' });

export function blank(): BlankValue {
  return BLANK;
}

export function isBlank(value: Value): boolean {
  return typeof value === 'object' && value !== null && value.kind === 'blank';
}

export function isDate(value: Value): value is DateValue {
  return typeof value === 'object' && value !== null && value.kind === 'date';
}

export function isDuration(value: Value): value is DurationValue {
  return typeof value === 'object' && value !== null && value.kind === 'duration';
}

export function makeDate(year: number, month: number, day: number): DateValue {
  return { kind: 'date', year, month, day };
}

export function makeDuration(days: number, hours: number, minutes: number): DurationValue {
  return { kind: 'duration', days, hours, minutes };
}

/** Days since the Unix epoch for a date value. Proleptic Gregorian, UTC. */
export function dateToEpochDay(date: DateValue): number {
  return daysSinceEpoch(date.year, date.month, date.day);
}

export function epochDayToDate(epochDay: number): DateValue {
  const found = dateFromDays(epochDay);
  return makeDate(found.year, found.month, found.day);
}

/** Total minutes for a duration value. */
export function durationToMinutes(duration: DurationValue): number {
  return duration.days * 24 * 60 + duration.hours * 60 + duration.minutes;
}

export function minutesToDuration(minutes: number): DurationValue {
  const days = Math.trunc(minutes / 1440);
  let rest = minutes - days * 1440;
  const hours = Math.trunc(rest / 60);
  rest -= hours * 60;
  return makeDuration(days, hours, rest);
}

export function valuesEqual(a: Value, b: Value): boolean {
  if (isBlank(a) || isBlank(b)) return isBlank(a) && isBlank(b);
  if (isDate(a) && isDate(b)) {
    return a.year === b.year && a.month === b.month && a.day === b.day;
  }
  if (isDuration(a) && isDuration(b)) {
    return durationToMinutes(a) === durationToMinutes(b);
  }
  if (typeof a !== typeof b) return false;
  return a === b;
}

/** Human-readable rendering, used by error messages and by result display. */
export function formatValue(value: Value): string {
  if (isBlank(value)) return 'BLANK()';
  if (isDate(value)) {
    const mm = String(value.month).padStart(2, '0');
    const dd = String(value.day).padStart(2, '0');
    return `${value.year}-${mm}-${dd}`;
  }
  if (isDuration(value)) return `${value.days}d ${value.hours}h ${value.minutes}m`;
  if (typeof value === 'string') return JSON.stringify(value);
  return String(value);
}
