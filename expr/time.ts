// The time semantics of the OpenDV formula language.
//
// The language has one date type: a calendar day, with no time of day. Every
// rule that reads such a date or moves it lives here, because the evaluator
// and the compiler have to mean the same thing. The compiler answers in SQL,
// and a rule written once cannot come to mean two different things.
//
// Some intervals land on a month and some are a fixed length, and the two
// are counted differently: a month is a place on the calendar, while a week
// is a span of seven days.

import { dateToEpochDay, epochDayToDate, makeDate, type DateValue } from './value';
import {
  daysInMonth as calendarDaysInMonth,
  weekdayOfDate,
} from './calendar';

/** An interval a date can be moved or counted in. */
export type TimeInterval =
  | 'year'
  | 'quarter'
  | 'month'
  | 'week'
  | 'day'
  | 'hour'
  | 'minute'
  | 'second';

/** The interval names, in the order they are offered to the reader. */
export const TIME_INTERVALS: readonly TimeInterval[] = [
  'year',
  'quarter',
  'month',
  'week',
  'day',
  'hour',
  'minute',
  'second',
];

/**
 * Reads an interval name.
 *
 * The name is written in text and read without regard to case, so that
 * "Month" and "month" name the same interval.
 */
export function parseTimeInterval(text: string): TimeInterval | null {
  const lowered = text.toLowerCase();
  for (const interval of TIME_INTERVALS) {
    if (interval === lowered) return interval;
  }
  return null;
}

/**
 * The number of days in a month, so that a day can be clamped to it.
 *
 * The calendar is asked rather than the Date object, because the Date
 * object remaps the years 0 to 99 and holds no year beyond 275759.
 */
export function daysInMonth(year: number, month: number): number {
  return calendarDaysInMonth(year, month);
}

/** The quarter a month falls in, the first quarter being January to March. */
export function quarterOfMonth(month: number): number {
  return Math.floor((month - 1) / 3) + 1;
}

/**
 * The day of the week, Sunday being 1.
 *
 * Sunday is 1 rather than 0 so that the number reads as a place in the week
 * the way the month does, and Monday is 2.
 */
export function weekdayOf(date: DateValue): number {
  return weekdayOfDate(date.year, date.month, date.day);
}

/**
 * Moves a date by a number of intervals.
 *
 * A year, a quarter and a month land on a month, so the day of the month is
 * clamped to the length of the month it lands in: the 31st of January plus
 * one month is the 29th of February of a leap year, and not the 3rd of
 * March. The other intervals are a fixed length, so they never move the day
 * of the month.
 *
 * An interval shorter than a day leaves a time of day behind, and the date
 * type has nowhere to keep it, so the day it lands on is the answer.
 */
export function addToDate(
  date: DateValue,
  interval: TimeInterval,
  count: number,
): DateValue {
  switch (interval) {
    case 'year':
      return shiftMonths(date, count * 12);
    case 'quarter':
      return shiftMonths(date, count * 3);
    case 'month':
      return shiftMonths(date, count);
    case 'week':
      return epochDayToDate(dateToEpochDay(date) + count * 7);
    case 'day':
      return epochDayToDate(dateToEpochDay(date) + count);
    case 'hour':
      return epochDayToDate(dateToEpochDay(date) + Math.floor(count / 24));
    case 'minute':
      return epochDayToDate(dateToEpochDay(date) + Math.floor(count / 1440));
    case 'second':
      return epochDayToDate(dateToEpochDay(date) + Math.floor(count / 86400));
  }
}

/**
 * Counts the whole intervals between two dates, counted towards the end.
 *
 * A year, a quarter and a month are counted on the calendar: the distance
 * between the two dates in years, quarters or months, whatever day of the
 * month they fall on. DATEDIFF("month", DATE(2024,1,1), DATE(2024,3,31)) is
 * 2, because March is two months after January, and DATEDIFF("month",
 * DATE(2024,1,31), DATE(2024,2,28)) is 1, because February is one month
 * after January even though the 31st of January plus one month overshoots
 * the 28th of February.
 *
 * The shorter intervals are counted in whole spans: the number of days
 * between the two dates for a day, the number of whole weeks for a week,
 * and a fixed multiple of that for an hour, a minute and a second. A date
 * before the other one gives a negative number.
 */
export function diffDates(
  start: DateValue,
  end: DateValue,
  interval: TimeInterval,
): number {
  const days = dateToEpochDay(end) - dateToEpochDay(start);
  switch (interval) {
    case 'year':
      return end.year - start.year;
    case 'quarter':
      return (
        (end.year - start.year) * 4 +
        (quarterOfMonth(end.month) - quarterOfMonth(start.month))
      );
    case 'month':
      return (end.year - start.year) * 12 + (end.month - start.month);
    case 'week':
      return Math.trunc(days / 7);
    case 'day':
      return days;
    case 'hour':
      return days * 24;
    case 'minute':
      return days * 1440;
    case 'second':
      return days * 86400;
  }
}

/**
 * Moves a date by a number of months, clamping the day to the month.
 *
 * The count may be negative, so the months are counted from the start of
 * the year rather than from the start of the month.
 */
function shiftMonths(date: DateValue, months: number): DateValue {
  const total = date.year * 12 + (date.month - 1) + months;
  const year = Math.floor(total / 12);
  const month = (((total % 12) + 12) % 12) + 1;
  return makeDate(year, month, Math.min(date.day, daysInMonth(year, month)));
}
