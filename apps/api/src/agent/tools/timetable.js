import { z } from "zod";
import { schoolToday } from "../../config/env.js";
import { hasPermission } from "../../middleware/access.js";
import * as calendar from "../../modules/calendar/calendar.service.js";
import * as teacherService from "../../modules/teachers/teachers.service.js";
import * as timetable from "../../modules/timetable/timetable.service.js";
import { ToolError, fullName, resolveClass } from "./helpers.js";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD");

/** One teacher by name. Without teachers:read only the user's own timetable can be asked for. */
async function resolveTeacher(ctx, name) {
  const all = await teacherService.getAll();
  const words = String(name).toLowerCase().split(/\s+/).filter(Boolean);
  const found = all.filter((t) => words.every((w) => fullName(t).toLowerCase().includes(w)));
  const mayAsk = hasPermission(ctx.req, "teachers:read");
  if (!mayAsk && !(found.length === 1 && found[0].id === ctx.user.teacherId)) {
    throw new ToolError("This user can only see their own timetable and their classes' timetables.");
  }
  if (found.length === 1) return found[0];
  if (!found.length) throw new ToolError(`No teacher matching "${name}".`);
  throw new ToolError(`"${name}" could be ${found.map(fullName).join(" or ")}. Which one?`);
}

export default [
  {
    name: "get_timetable",
    description:
      "Lessons of a class or a teacher on one date (default today), with times and any cover. Give class_name or teacher_name.",
    permission: "classes:read",
    input: z.object({
      class_name: z.string().max(100).optional(),
      teacher_name: z.string().max(100).optional(),
      date: isoDate.optional().describe("YYYY-MM-DD, default today"),
    }),
    label: (i) => `Looking up the timetable of ${i.class_name ?? i.teacher_name ?? "a class"}`,
    async run({ class_name, teacher_name, date = schoolToday() }, ctx) {
      if (Boolean(class_name) === Boolean(teacher_name)) throw new ToolError("Give a class_name or a teacher_name.");
      const weekday = calendar.WEEKDAYS[calendar.weekdayOf(date)];
      const line = (l) => ({
        period: l.period.name,
        time: `${l.period.starts_at}-${l.period.ends_at}`,
        class: l.class_name,
        subject: l.subject,
        ...(l.covered_by ? { covered_by: l.covered_by } : {}),
        ...(l.covering_for ? { covering_for: l.covering_for } : {}),
      });
      if (teacher_name) {
        const teacher = await resolveTeacher(ctx, teacher_name);
        const { closed, lessons } = await timetable.teacherDay(teacher.id, date);
        return { date, weekday, teacher: fullName(teacher), school_closed: closed, lessons: lessons.map(line) };
      }
      const room = await resolveClass(ctx, class_name);
      const closed = await calendar.closedReason(date);
      if (closed) return { date, weekday, class: room.name, school_closed: closed, lessons: [] };
      const { periods, lessons } = await timetable.week({ classroom_id: room.id });
      const today = lessons.filter((l) => l.weekday === calendar.weekdayOf(date));
      const cover = new Map(
        (await timetable.coverOn(date)).map((c) => [`${c.class_name}:${c.period_id}`, c.teacher_name])
      );
      return {
        date,
        weekday,
        class: room.name,
        lessons: periods.flatMap((period) =>
          today
            .filter((l) => l.period_id === period.id)
            .map((l) => ({
              ...line({ ...l, period, covered_by: cover.get(`${l.class_name}:${l.period_id}`) }),
              teacher: l.teacher_name ?? "not assigned",
            }))
        ),
      };
    },
  },
  {
    name: "find_free_teachers",
    description: "Teachers with no lesson or cover in each period of a date (default today), e.g. to cover an absence.",
    permission: "teachers:read",
    input: z.object({
      date: isoDate.optional().describe("YYYY-MM-DD, default today"),
      period: z.string().max(50).optional().describe('Only this period, e.g. "Period 3"'),
    }),
    label: (i) => `Finding teachers free ${i.period ? `in ${i.period}` : "by period"}`,
    async run({ date = schoolToday(), period }) {
      const closed = await calendar.closedReason(date);
      if (closed) return { date, school_closed: closed };
      const all = (await timetable.periods()).filter((p) => !p.is_break);
      const wanted = period
        ? all.filter((p) => p.name.toLowerCase() === period.toLowerCase() || p.name.replace(/\D/g, "") === period)
        : all;
      if (!wanted.length)
        throw new ToolError(`No such period. Periods: ${all.map((p) => p.name).join(", ") || "none"}.`);
      const weekday = calendar.weekdayOf(date);
      const result = [];
      for (const p of wanted) {
        const free = await timetable.freeTeachers({ weekday, period_id: p.id, day: date });
        result.push({ period: p.name, time: `${p.starts_at}-${p.ends_at}`, free: free.map((t) => t.name) });
      }
      return { date, weekday: calendar.WEEKDAYS[weekday], periods: result };
    },
  },
  {
    name: "get_school_calendar",
    description:
      "Whether the school is open on a date (default today), its school days, and holidays in the next 6 months.",
    permission: "dashboard:read",
    input: z.object({ date: isoDate.optional().describe("YYYY-MM-DD, default today") }),
    label: () => "Checking the school calendar",
    async run({ date = schoolToday() }) {
      const until = new Date(`${date}T00:00:00Z`);
      until.setUTCDate(until.getUTCDate() + 183);
      const closed = await calendar.closedReason(date);
      const { school_days, holidays } = await calendar.overview({ from: date, to: until.toISOString().slice(0, 10) });
      return {
        date,
        weekday: calendar.WEEKDAYS[calendar.weekdayOf(date)],
        open: !closed,
        closed_because: closed,
        school_days: school_days.map((d) => calendar.WEEKDAYS[d]),
        holidays: holidays.map(({ name, starts_on, ends_on }) => ({ name, starts_on, ends_on })),
      };
    },
  },
];
