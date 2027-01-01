/** Small calculations for the timetable screens. */

const TONES = ["blue", "violet", "green", "amber", "rose", "teal"];
// The subjects every school has, so that they never share a colour.
const USUAL = [
  [/^math/, "blue"],
  [/^(general )?science/, "violet"],
  [/^urdu/, "green"],
  [/^computer/, "amber"],
  [/^english/, "rose"],
  [/^islam/, "teal"],
];

/** The same subject always gets the same colour, on every timetable. */
export function subjectTone(subject) {
  const name = String(subject).trim().toLowerCase();
  const usual = USUAL.find(([pattern]) => pattern.test(name));
  if (usual) return usual[1];
  let sum = 0;
  for (const ch of name) sum = (sum * 31 + ch.codePointAt(0)) % 9973;
  return TONES[sum % TONES.length];
}

export const lessonAt = (lessons, weekday, periodId) =>
  lessons.find((l) => l.weekday === weekday && l.period_id === periodId) ?? null;

/** Totals for the line above a timetable. */
export function weekSummary({ days, periods, lessons }) {
  const teaching = periods.filter((p) => !p.is_break).length;
  return {
    filled: lessons.length,
    slots: teaching * days.length,
    withoutTeacher: lessons.filter((l) => !l.teacher_id).length,
  };
}

/** The next teaching period of the same day, for filling a day one period after another. */
export function nextPeriod(periods, periodId) {
  const teaching = periods.filter((p) => !p.is_break);
  return teaching[teaching.findIndex((p) => p.id === periodId) + 1] ?? null;
}

const toMinutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const toTime = (minutes) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** One more period after the last one, as long as the one before it. */
export function addPeriod(periods) {
  const last = periods.at(-1);
  const lessons = periods.filter((p) => !p.is_break);
  const previous = lessons.at(-1);
  const length = previous ? Math.max(5, toMinutes(previous.ends_at) - toMinutes(previous.starts_at)) : 40;
  const start = last ? toMinutes(last.ends_at) : 8 * 60;
  const end = Math.min(start + length, 23 * 60 + 59);
  return [
    ...periods,
    { name: `Period ${lessons.length + 1}`, starts_at: toTime(start), ends_at: toTime(end), is_break: false },
  ];
}

/** A usual school day to start from: eight 40-minute periods from 8:00 with a break after the fourth. */
export function usualDay() {
  let list = [];
  for (let i = 0; i < 4; i++) list = addPeriod(list);
  list.push({ name: "Break", starts_at: "10:40", ends_at: "11:10", is_break: true });
  for (let i = 0; i < 4; i++) list = addPeriod(list);
  return list;
}

/** Free teachers, best first: those who teach the subject, then whoever has the lightest day. */
export function rankTeachers(teachers, subject) {
  const wanted = String(subject ?? "")
    .trim()
    .toLowerCase();
  const teachesIt = (t) =>
    Boolean(wanted) &&
    String(t.subject ?? "")
      .trim()
      .toLowerCase() === wanted;
  return teachers
    .map((t) => ({ ...t, teaches_it: teachesIt(t) }))
    .sort(
      (a, b) => b.teaches_it - a.teaches_it || a.lessons_that_day - b.lessons_that_day || a.name.localeCompare(b.name)
    );
}
