/** Calendar arithmetic on YYYY-MM-DD strings (whole days, no time-zone shifts). */

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
/** The order a week is shown in: Monday first, Sunday last. */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

const utc = (day) => new Date(`${day}T00:00:00Z`);
const iso = (date) => date.toISOString().slice(0, 10);

export const weekdayOf = (day) => utc(day).getUTCDay();

export function addDays(day, n) {
  const date = utc(day);
  date.setUTCDate(date.getUTCDate() + n);
  return iso(date);
}

/** "2027-01" moved by n months. */
export function addMonths(month, n) {
  const date = utc(`${month}-01`);
  date.setUTCMonth(date.getUTCMonth() + n);
  return iso(date).slice(0, 7);
}

export const monthLabel = (month) =>
  new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(utc(`${month}-01`));

/** "Mon, 4 Jan 2027" */
export const dayLabel = (day) =>
  new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(utc(day));

/** The days of a month's grid: whole weeks from Monday to Sunday, covering the month. */
export function monthGrid(month) {
  const first = `${month}-01`;
  const last = addDays(`${addMonths(month, 1)}-01`, -1);
  let day = addDays(first, -((weekdayOf(first) + 6) % 7));
  const end = addDays(last, (7 - weekdayOf(last)) % 7);
  const days = [];
  for (; day <= end; day = addDays(day, 1)) days.push(day);
  return days;
}

export const holidayOn = (holidays, day) => holidays.find((h) => h.starts_on <= day && h.ends_on >= day) ?? null;

/** How many days the school is open in a month. */
export const openDays = (month, { school_days, holidays }) =>
  monthGrid(month).filter(
    (day) => day.startsWith(month) && school_days.includes(weekdayOf(day)) && !holidayOn(holidays, day)
  ).length;
