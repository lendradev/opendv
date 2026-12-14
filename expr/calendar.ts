// The calendar.
//
// The language counts days the way a calendar does, and the calendar is
// proleptic Gregorian: the leap year is the one the rule says, every four
// years except the centuries that are not divisible by four hundred.
//
// The arithmetic is written out rather than asked of the Date object,
// because the Date object cannot represent every year the language can:
// it remaps the years 0 to 99 to the years 1900 to 1999, and it holds no
// year beyond 275759. A formula about a date must mean the same thing
// whatever the year is.

/** Whether a year is a leap year in the proleptic Gregorian calendar. */
export function isLeapYear(year: number): boolean {
  if (year % 4 !== 0) return false;
  if (year % 100 !== 0) return true;
  return year % 400 === 0;
}

/** The months of a year, and how long each of them is. */
const MONTH_LENGTHS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/**
 * The years a date may fall in.
 *
 * The engine holds a date from the year 1 to the year 294247, and a date
 * that can be moved holds that range too. A year outside it is refused by
 * the language rather than left to the engine, because the engine refuses
 * it as a message about SQL and the reader is shown that message word for
 * word.
 *
 * The language does not have a year zero, and a year before the first
 * year is not a date a reader writes.
 */
export const FIRST_YEAR = 1;
export const LAST_YEAR = 294_246;

/** Whether a year is a year a date may fall in. */
export function isPossibleYear(year: number): boolean {
  return Number.isInteger(year) && year >= FIRST_YEAR && year <= LAST_YEAR;
}

/**
 * The number of days in a month of a year.
 *
 * The month has to be a month of the year, so a month outside the year
 * has no length.
 */
export function daysInMonth(year: number, month: number): number {
  if (month === 2 && isLeapYear(year)) return 29;
  return MONTH_LENGTHS[month - 1] ?? 0;
}

/**
 * The days from the first of January of the first year to the first of
 * January of a year.
 *
 * There is no year zero in this calendar, so the count is made from the
 * year before the first year.
 */
function daysBeforeYear(year: number): number {
  const y = year - 1;
  return 365 * y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400);
}

/** The days from the first of January of the first year to a date. */
export function daysSinceFirstYear(year: number, month: number, day: number): number {
  let dayOfYear = day;
  for (let index = 1; index < month; index += 1) {
    dayOfYear += daysInMonth(year, index);
  }
  return daysBeforeYear(year) + dayOfYear - 1;
}

/** The days from the first of January of the first year to the Unix epoch. */
const EPOCH = 719_162;

/**
 * The days since the Unix epoch for a date.
 *
 * The count is made the way the calendar is made: the whole years, the
 * whole months and the days, each counted on its own.
 */
export function daysSinceEpoch(year: number, month: number, day: number): number {
  return daysSinceFirstYear(year, month, day) - EPOCH;
}

/** The date that is a number of days after the Unix epoch. */
export function dateFromDays(days: number): {
  year: number;
  month: number;
  day: number;
} {
  const target = days + EPOCH;
  // The year is found by counting the whole years first, and then the
  // year is corrected if the guess was a day out.
  let year = Math.floor(target / 365.2425) + 1;
  while (daysBeforeYear(year) > target) year -= 1;
  while (daysBeforeYear(year + 1) <= target) year += 1;
  let remaining = target - daysBeforeYear(year);
  let month = 1;
  while (remaining >= daysInMonth(year, month)) {
    remaining -= daysInMonth(year, month);
    month += 1;
  }
  return { year, month, day: remaining + 1 };
}

/**
 * The day of the week a date falls on.
 *
 * Sunday is 1 rather than 0, so that the number reads as a place in the
 * week the way the month does, and Monday is 2.
 */
export function weekdayOfDate(year: number, month: number, day: number): number {
  // The Unix epoch was a Thursday, which is the fifth day of the week
  // counting Sunday as the first.
  const days = daysSinceEpoch(year, month, day);
  return (((days + 4) % 7) + 7) % 7 + 1;
}
