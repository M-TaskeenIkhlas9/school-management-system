/**
 * The timetable: the school day's periods, each class's lessons through the week, and cover for a
 * teacher who is away. A class or a teacher can never be in two places at once: the database's
 * unique keys guarantee it, and the errors here say who or what is in the way.
 */
import pool from "../../db/pool.js";
import { inTransaction } from "../../db/transaction.js";
import { schoolToday } from "../../config/env.js";
import { createError } from "../../middleware/errorHandler.js";
import { school } from "../settings/school.js";
import { WEEKDAYS, closedReason, weekdayOf } from "../calendar/calendar.service.js";

const isDuplicate = (err) => err.code === "ER_DUP_ENTRY";
const teacherName = (alias) => `CONCAT(${alias}.first_name, ' ', ${alias}.last_name)`;

// ---------- Periods ----------

export async function periods(conn = pool) {
  const [rows] = await conn.query(
    `SELECT id, name, TIME_FORMAT(starts_at, '%H:%i') AS starts_at, TIME_FORMAT(ends_at, '%H:%i') AS ends_at, is_break
     FROM timetable_periods ORDER BY timetable_periods.starts_at, id`
  );
  return rows.map((p) => ({ ...p, is_break: Boolean(p.is_break) }));
}

/**
 * Replace the periods of the school day. Periods keep their lessons when they are renamed or moved;
 * removing one (or making it a break) deletes its lessons, which needs `confirm`.
 */
export async function savePeriods(list, { confirm = false } = {}) {
  const sorted = [...list].sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  for (const [i, p] of sorted.entries()) {
    if (p.ends_at <= p.starts_at) throw createError(400, `${p.name} ends before it starts`, "VALIDATION_ERROR");
    const next = sorted[i + 1];
    if (next && next.starts_at < p.ends_at) {
      throw createError(400, `${p.name} and ${next.name} overlap`, "VALIDATION_ERROR");
    }
  }
  return inTransaction(async (conn) => {
    const [existing] = await conn.query("SELECT id FROM timetable_periods FOR UPDATE");
    const known = new Set(existing.map((p) => p.id));
    const kept = sorted.filter((p) => p.id);
    if (kept.some((p) => !known.has(p.id))) {
      throw createError(409, "The periods were changed by someone else. Reload and try again.", "STALE_PERIODS");
    }
    const keptIds = new Set(kept.map((p) => p.id));
    const removed = [...known].filter((id) => !keptIds.has(id));
    const losing = [...removed, ...kept.filter((p) => p.is_break).map((p) => p.id)];
    if (losing.length) {
      const [[{ lessons }]] = await conn.query(
        "SELECT COUNT(*) AS lessons FROM timetable_lessons WHERE period_id IN (?)",
        [losing]
      );
      if (lessons && !confirm) {
        throw createError(
          409,
          `This removes ${lessons} ${lessons === 1 ? "lesson" : "lessons"} from the timetable`,
          "LESSONS_AFFECTED"
        );
      }
      await conn.query("DELETE FROM timetable_lessons WHERE period_id IN (?)", [losing]);
    }
    if (removed.length) await conn.query("DELETE FROM timetable_periods WHERE id IN (?)", [removed]);
    for (const p of sorted) {
      const values = [p.name, p.starts_at, p.ends_at, p.is_break ? 1 : 0];
      if (p.id) {
        await conn.execute(
          "UPDATE timetable_periods SET name = ?, starts_at = ?, ends_at = ?, is_break = ? WHERE id = ?",
          [...values, p.id]
        );
      } else {
        await conn.execute(
          "INSERT INTO timetable_periods (name, starts_at, ends_at, is_break) VALUES (?, ?, ?, ?)",
          values
        );
      }
    }
    return periods(conn);
  });
}

// ---------- Lessons ----------

const LESSON = `SELECT l.id, l.classroom_id, c.name AS class_name, c.section AS class_section, l.weekday, l.period_id,
    l.subject, l.teacher_id, ${teacherName("t")} AS teacher_name
  FROM timetable_lessons l
  JOIN classrooms c ON c.id = l.classroom_id AND c.is_active = 1
  LEFT JOIN teachers t ON t.id = l.teacher_id`;

/** The week of one class or one teacher: the school's days and periods, and the lessons in them. */
export async function week({ classroom_id = null, teacher_id = null }) {
  const [lessons] = await pool.query(
    `${LESSON} WHERE ${classroom_id ? "l.classroom_id = ?" : "l.teacher_id = ?"} ORDER BY l.weekday, l.period_id`,
    [classroom_id ?? teacher_id]
  );
  // A day with lessons still shows if the school stops opening on it, so they can be moved.
  const days = [...new Set([...school().school_days, ...lessons.map((l) => l.weekday)])];
  // Weeks run from Monday; Sunday comes last.
  days.sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
  return { days, periods: await periods(), lessons };
}

async function lessonById(id, conn = pool) {
  const [[row]] = await conn.query(`${LESSON} WHERE l.id = ?`, [id]);
  return row ?? null;
}

async function activeTeacher(id, conn = pool) {
  const [[row]] = await conn.execute(
    `SELECT id, ${teacherName("t")} AS name, subject FROM teachers t WHERE id = ? AND is_active = 1`,
    [id]
  );
  if (!row) throw createError(400, "Teacher not found", "TEACHER_NOT_FOUND");
  return row;
}

async function teachingPeriod(id, conn) {
  const period = (await periods(conn)).find((p) => p.id === id);
  if (!period) throw createError(400, "Period not found", "PERIOD_NOT_FOUND");
  if (period.is_break) throw createError(400, `${period.name} is a break`, "PERIOD_IS_BREAK");
  return period;
}

/** Put a subject (and teacher) in a class's period, replacing what was there. */
export async function setLesson({ classroom_id, weekday, period_id, subject, teacher_id = null }) {
  if (!school().school_days.includes(weekday)) {
    throw createError(400, `The school is closed on ${WEEKDAYS[weekday]}s`, "SCHOOL_CLOSED");
  }
  return inTransaction(async (conn) => {
    const [[room]] = await conn.execute("SELECT id FROM classrooms WHERE id = ? AND is_active = 1", [classroom_id]);
    if (!room) throw createError(400, "Class not found", "CLASS_NOT_FOUND");
    const period = await teachingPeriod(period_id, conn);
    const teacher = teacher_id ? await activeTeacher(teacher_id, conn) : null;

    const [[current]] = await conn.execute(
      "SELECT id FROM timetable_lessons WHERE classroom_id = ? AND weekday = ? AND period_id = ? FOR UPDATE",
      [classroom_id, weekday, period_id]
    );
    if (teacher) {
      if (current) {
        // They take the lesson for good, so cover they had arranged for it is no longer needed.
        await conn.execute("DELETE FROM timetable_cover WHERE lesson_id = ? AND teacher_id = ?", [
          current.id,
          teacher.id,
        ]);
      }
      const [[covering]] = await conn.execute(
        `SELECT DATE_FORMAT(day, '%Y-%m-%d') AS day FROM timetable_cover
         WHERE teacher_id = ? AND period_id = ? AND day >= ? AND DAYOFWEEK(day) - 1 = ? ORDER BY timetable_cover.day LIMIT 1`,
        [teacher.id, period_id, schoolToday(), weekday]
      );
      if (covering) {
        throw createError(
          409,
          `${teacher.name} is covering another class in ${period.name} on ${covering.day}. Change that cover first.`,
          "TEACHER_BUSY"
        );
      }
    }
    try {
      if (current) {
        await conn.execute("UPDATE timetable_lessons SET subject = ?, teacher_id = ? WHERE id = ?", [
          subject,
          teacher_id,
          current.id,
        ]);
        return await lessonById(current.id, conn);
      }
      const [res] = await conn.execute(
        "INSERT INTO timetable_lessons (classroom_id, weekday, period_id, subject, teacher_id) VALUES (?, ?, ?, ?, ?)",
        [classroom_id, weekday, period_id, subject, teacher_id]
      );
      return await lessonById(res.insertId, conn);
    } catch (err) {
      if (!isDuplicate(err)) throw err;
      const [[busy]] = await conn.query(`${LESSON} WHERE l.teacher_id = ? AND l.weekday = ? AND l.period_id = ?`, [
        teacher_id,
        weekday,
        period_id,
      ]);
      throw createError(
        409,
        busy
          ? `${teacher.name} already teaches ${busy.subject} to ${busy.class_name} in ${period.name} on ${WEEKDAYS[weekday]}`
          : "Someone else just changed this period. Reload and try again.",
        "TEACHER_BUSY"
      );
    }
  });
}

export async function removeLesson(id) {
  const lesson = await lessonById(id);
  if (!lesson) throw createError(404, "Lesson not found", "NOT_FOUND");
  await pool.execute("DELETE FROM timetable_lessons WHERE id = ?", [id]);
  return lesson;
}

/**
 * Copy a class's day onto other days. Periods already filled are left as they are, and a lesson whose
 * teacher is busy then is copied without a teacher, so nothing is overwritten or double booked.
 */
export async function copyDay({ classroom_id, from, to }) {
  const work = async (conn) => {
    const [source] = await conn.execute(
      "SELECT period_id, subject, teacher_id FROM timetable_lessons WHERE classroom_id = ? AND weekday = ?",
      [classroom_id, from]
    );
    if (!source.length) throw createError(400, `${WEEKDAYS[from]} has no lessons to copy`, "NOTHING_TO_COPY");
    const targets = [...new Set(to)].filter((d) => d !== from && school().school_days.includes(d));
    let copied = 0;
    let withoutTeacher = 0;
    for (const weekday of targets) {
      const [filled] = await conn.execute(
        "SELECT period_id FROM timetable_lessons WHERE classroom_id = ? AND weekday = ? FOR UPDATE",
        [classroom_id, weekday]
      );
      const [busy] = await conn.execute(
        "SELECT teacher_id, period_id FROM timetable_lessons WHERE weekday = ? AND teacher_id IS NOT NULL",
        [weekday]
      );
      const taken = new Set(filled.map((l) => l.period_id));
      const busyAt = new Set(busy.map((l) => `${l.teacher_id}:${l.period_id}`));
      for (const lesson of source) {
        if (taken.has(lesson.period_id)) continue;
        const clash = lesson.teacher_id && busyAt.has(`${lesson.teacher_id}:${lesson.period_id}`);
        await conn.execute(
          "INSERT INTO timetable_lessons (classroom_id, weekday, period_id, subject, teacher_id) VALUES (?, ?, ?, ?, ?)",
          [classroom_id, weekday, lesson.period_id, lesson.subject, clash ? null : lesson.teacher_id]
        );
        copied += 1;
        if (clash) withoutTeacher += 1;
      }
    }
    return { copied, without_teacher: withoutTeacher };
  };
  try {
    return await inTransaction(work);
  } catch (err) {
    if (!isDuplicate(err)) throw err;
    throw createError(409, "Someone else just changed the timetable. Try again.", "TIMETABLE_CHANGED");
  }
}

// ---------- Free teachers and cover ----------

/**
 * Teachers with no lesson in a period of a weekday; with `day`, also not covering then and not away
 * (someone else is taking one of their lessons that day). Lightest day first.
 */
export async function freeTeachers({ weekday, period_id, day = null }) {
  const [rows] = await pool.query(
    `SELECT t.id, ${teacherName("t")} AS name, t.subject,
            (SELECT COUNT(*) FROM timetable_lessons l WHERE l.teacher_id = t.id AND l.weekday = ?)
            + (SELECT COUNT(*) FROM timetable_cover v WHERE v.teacher_id = t.id AND v.day = ?) AS lessons_that_day
     FROM teachers t
     WHERE t.is_active = 1
       AND NOT EXISTS (SELECT 1 FROM timetable_lessons l WHERE l.teacher_id = t.id AND l.weekday = ? AND l.period_id = ?)
       AND NOT EXISTS (SELECT 1 FROM timetable_cover v WHERE v.teacher_id = t.id AND v.day = ? AND v.period_id = ?)
       AND NOT EXISTS (SELECT 1 FROM timetable_cover v JOIN timetable_lessons l ON l.id = v.lesson_id
                       WHERE v.day = ? AND l.teacher_id = t.id)
     ORDER BY lessons_that_day, name`,
    [weekday, day, weekday, period_id, day, period_id, day]
  );
  return rows.map((t) => ({ ...t, lessons_that_day: Number(t.lessons_that_day) }));
}

const COVER = `SELECT v.id, v.lesson_id, v.period_id, v.teacher_id, ${teacherName("t")} AS teacher_name
  FROM timetable_cover v JOIN teachers t ON t.id = v.teacher_id`;

const byPeriod = async () => new Map((await periods()).map((p, order) => [p.id, { ...p, order }]));

/** A teacher's lessons on one date, each with who covers it or who could. */
export async function coverPlan({ day, teacher_id }) {
  const teacher = await activeTeacher(teacher_id);
  const closed = await closedReason(day);
  if (closed) return { day, teacher, closed, lessons: [] };
  const weekday = weekdayOf(day);
  const [lessons] = await pool.query(`${LESSON} WHERE l.teacher_id = ? AND l.weekday = ?`, [teacher_id, weekday]);
  const [covers] = await pool.query(`${COVER} WHERE v.day = ?`, [day]);
  const times = await byPeriod();
  const plan = [];
  for (const lesson of lessons) {
    const cover = covers.find((c) => c.lesson_id === lesson.id) ?? null;
    plan.push({
      ...lesson,
      period: times.get(lesson.period_id),
      cover,
      free: cover
        ? []
        : (await freeTeachers({ weekday, period_id: lesson.period_id, day })).filter((t) => t.id !== teacher.id),
    });
  }
  plan.sort((a, b) => a.period.order - b.period.order);
  return { day, teacher, closed: null, lessons: plan };
}

/** Everything covered on a date, for the staff-room list. */
export async function coverOn(day) {
  const times = await byPeriod();
  const [rows] = await pool.query(
    `SELECT v.id, v.period_id, c.name AS class_name, l.subject, ${teacherName("away")} AS away_name,
            ${teacherName("t")} AS teacher_name
     FROM timetable_cover v
     JOIN timetable_lessons l ON l.id = v.lesson_id
     JOIN classrooms c ON c.id = l.classroom_id
     JOIN teachers t ON t.id = v.teacher_id
     LEFT JOIN teachers away ON away.id = l.teacher_id
     WHERE v.day = ?`,
    [day]
  );
  return rows
    .map((r) => ({ ...r, period: times.get(r.period_id) }))
    .sort((a, b) => a.period.order - b.period.order || a.class_name.localeCompare(b.class_name));
}

/** Give one lesson on one date to another teacher (replacing an earlier choice). */
export async function assignCover({ day, lesson_id, teacher_id }, userId) {
  if (day < schoolToday())
    throw createError(400, "Cover can't be arranged for a day that has passed", "VALIDATION_ERROR");
  const closed = await closedReason(day);
  if (closed) throw createError(400, `The school is closed that day (${closed})`, "SCHOOL_CLOSED");
  const weekday = weekdayOf(day);
  return inTransaction(async (conn) => {
    const lesson = await lessonById(lesson_id, conn);
    if (!lesson || lesson.weekday !== weekday) {
      throw createError(400, `That lesson isn't on ${WEEKDAYS[weekday]}`, "VALIDATION_ERROR");
    }
    const teacher = await activeTeacher(teacher_id, conn);
    if (teacher.id === lesson.teacher_id) {
      throw createError(400, `${teacher.name} is the teacher of this lesson`, "VALIDATION_ERROR");
    }
    const [[own]] = await conn.query(`${LESSON} WHERE l.teacher_id = ? AND l.weekday = ? AND l.period_id = ?`, [
      teacher_id,
      weekday,
      lesson.period_id,
    ]);
    if (own) throw createError(409, `${teacher.name} teaches ${own.class_name} in that period`, "TEACHER_BUSY");
    await conn.execute("DELETE FROM timetable_cover WHERE day = ? AND lesson_id = ?", [day, lesson_id]);
    try {
      const [res] = await conn.execute(
        "INSERT INTO timetable_cover (day, lesson_id, period_id, teacher_id, created_by) VALUES (?, ?, ?, ?, ?)",
        [day, lesson_id, lesson.period_id, teacher_id, userId]
      );
      const [[cover]] = await conn.query(`${COVER} WHERE v.id = ?`, [res.insertId]);
      return { ...cover, day, class_name: lesson.class_name, subject: lesson.subject };
    } catch (err) {
      if (isDuplicate(err)) {
        throw createError(409, `${teacher.name} is already covering another class in that period`, "TEACHER_BUSY");
      }
      throw err;
    }
  });
}

export async function removeCover(id) {
  const [res] = await pool.execute("DELETE FROM timetable_cover WHERE id = ?", [id]);
  if (!res.affectedRows) throw createError(404, "Cover not found", "NOT_FOUND");
}

/** One teacher's day in order: their own lessons (and who covers them), and lessons they cover. */
export async function teacherDay(teacherId, day = schoolToday()) {
  const closed = await closedReason(day);
  if (closed) return { day, closed, lessons: [] };
  const times = await byPeriod();
  const [own] = await pool.query(`${LESSON} WHERE l.teacher_id = ? AND l.weekday = ?`, [teacherId, weekdayOf(day)]);
  const [covers] = await pool.query(`${COVER} WHERE v.day = ?`, [day]);
  const [covering] = await pool.query(
    `${LESSON} JOIN timetable_cover v ON v.lesson_id = l.id AND v.day = ? WHERE v.teacher_id = ?`,
    [day, teacherId]
  );
  const lessons = [
    ...own.map((l) => ({
      ...l,
      covering_for: null,
      covered_by: covers.find((c) => c.lesson_id === l.id)?.teacher_name ?? null,
    })),
    ...covering.map((l) => ({ ...l, covering_for: l.teacher_name ?? "no teacher", covered_by: null })),
  ].map((l) => ({
    id: l.id,
    class_name: l.class_name,
    subject: l.subject,
    period: times.get(l.period_id),
    covering_for: l.covering_for,
    covered_by: l.covered_by,
  }));
  lessons.sort((a, b) => a.period.order - b.period.order);
  return { day, closed: null, lessons };
}
