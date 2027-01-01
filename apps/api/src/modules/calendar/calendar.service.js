/**
 * The school calendar: the weekdays the school is open (Calendar page, or SCHOOL_DAYS) and its
 * holidays. Automations that run on school days, the morning briefing and the timetable follow it.
 */
import pool from "../../db/pool.js";
import { schoolToday } from "../../config/env.js";
import { createError } from "../../middleware/errorHandler.js";
import { school } from "../settings/school.js";

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** 0 (Sunday) … 6 (Saturday) for a YYYY-MM-DD day. */
export const weekdayOf = (day) => new Date(`${day}T00:00:00Z`).getUTCDay();

const COLUMNS = `id, name, DATE_FORMAT(starts_on, '%Y-%m-%d') AS starts_on, DATE_FORMAT(ends_on, '%Y-%m-%d') AS ends_on`;

/** Holidays touching the given days (both optional), earliest first. */
export async function listHolidays({ from = null, to = null } = {}) {
  const [rows] = await pool.query(
    `SELECT ${COLUMNS} FROM school_holidays
     WHERE ${from ? "ends_on >= ?" : "1 = 1"} AND ${to ? "starts_on <= ?" : "1 = 1"}
     ORDER BY school_holidays.starts_on, id`,
    [from, to].filter(Boolean)
  );
  return rows;
}

/** Why the school is closed on a day: a holiday's name, "Sunday", or null when it is open. */
const reasonFrom = (holidays, day) => {
  const holiday = holidays.find((h) => h.starts_on <= day && h.ends_on >= day);
  if (holiday) return holiday.name;
  const weekday = weekdayOf(day);
  return school().school_days.includes(weekday) ? null : WEEKDAYS[weekday];
};

export async function closedReason(day = schoolToday()) {
  return reasonFrom(await listHolidays({ from: day, to: day }), day);
}

/** A test for holidays from `from` on, for working out many days without a query for each. */
export async function holidayTest(from = schoolToday()) {
  const holidays = await listHolidays({ from });
  return (day) => holidays.some((h) => h.starts_on <= day && h.ends_on >= day);
}

/** Everything the Calendar page shows. */
export async function overview({ from, to } = {}) {
  const today = schoolToday();
  const closed = await closedReason(today);
  return {
    school_days: school().school_days,
    holidays: await listHolidays({ from, to }),
    today: { day: today, weekday: WEEKDAYS[weekdayOf(today)], open: !closed, reason: closed },
  };
}

export async function getHoliday(id) {
  const [[row]] = await pool.execute(`SELECT ${COLUMNS} FROM school_holidays WHERE id = ?`, [id]);
  if (!row) throw createError(404, "Holiday not found", "NOT_FOUND");
  return row;
}

function assertDates({ starts_on, ends_on }) {
  if (ends_on < starts_on) throw createError(400, "The last day can't be before the first day", "VALIDATION_ERROR");
}

export async function addHoliday({ name, starts_on, ends_on }, userId) {
  const holiday = { starts_on, ends_on: ends_on || starts_on };
  assertDates(holiday);
  const [res] = await pool.execute(
    "INSERT INTO school_holidays (name, starts_on, ends_on, created_by) VALUES (?, ?, ?, ?)",
    [name, holiday.starts_on, holiday.ends_on, userId]
  );
  return getHoliday(res.insertId);
}

export async function updateHoliday(id, changes) {
  const merged = { ...(await getHoliday(id)), ...changes };
  merged.ends_on ||= merged.starts_on;
  assertDates(merged);
  await pool.execute("UPDATE school_holidays SET name = ?, starts_on = ?, ends_on = ? WHERE id = ?", [
    merged.name,
    merged.starts_on,
    merged.ends_on,
    id,
  ]);
  return getHoliday(id);
}

export async function removeHoliday(id) {
  const holiday = await getHoliday(id);
  await pool.execute("DELETE FROM school_holidays WHERE id = ?", [id]);
  return holiday;
}

// Pakistan's holidays with a fixed date. Eid, Ashura and Eid Milad-un-Nabi follow the moon, so the
// school adds them when they are announced.
const NATIONAL = [
  ["02-05", "Kashmir Solidarity Day"],
  ["03-23", "Pakistan Day"],
  ["05-01", "Labour Day"],
  ["05-28", "Youm-e-Takbeer"],
  ["08-14", "Independence Day"],
  ["11-09", "Iqbal Day"],
  ["12-25", "Quaid-e-Azam Day"],
];

/** Add a year's fixed-date national holidays, leaving out days that are already in the calendar. */
export async function addNationalHolidays(year, userId) {
  const existing = await listHolidays({ from: `${year}-01-01`, to: `${year}-12-31` });
  const added = [];
  for (const [date, name] of NATIONAL) {
    const day = `${year}-${date}`;
    if (existing.some((h) => h.starts_on <= day && h.ends_on >= day)) continue;
    added.push(await addHoliday({ name, starts_on: day }, userId));
  }
  return added;
}
