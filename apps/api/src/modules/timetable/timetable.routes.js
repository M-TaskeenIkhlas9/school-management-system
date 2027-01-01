import { Router } from "express";
import { z } from "zod";
import * as timetable from "./timetable.service.js";
import validate, {
  idParam,
  isoDate,
  optionalDate,
  optionalId,
  parseQuery,
  requiredId,
  requiredText,
} from "../../middleware/validate.js";
import { assertClassAccess, hasPermission, requirePermission } from "../../middleware/access.js";
import { createError } from "../../middleware/errorHandler.js";
import { schoolToday } from "../../config/env.js";
import { audit } from "../../lib/audit.js";

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "must be a time (HH:MM)");
const weekday = z.coerce.number().int().min(0).max(6);

const periodsSchema = z.object({
  periods: z
    .array(
      z.object({
        id: optionalId(),
        name: requiredText(50),
        starts_at: time,
        ends_at: time,
        is_break: z.boolean().optional(),
      })
    )
    .min(1)
    .max(20),
  confirm: z.boolean().optional(),
});
const weekQuery = z.object({ classroom_id: optionalId(), teacher_id: optionalId() });
const freeQuery = z.object({ weekday, period_id: requiredId() });
const lessonSchema = z.object({
  classroom_id: requiredId(),
  weekday,
  period_id: requiredId(),
  subject: requiredText(100),
  teacher_id: optionalId(),
});
const copySchema = z.object({ classroom_id: requiredId(), from: weekday, to: z.array(weekday).min(1).max(7) });
const coverQuery = z.object({ day: optionalDate(), teacher_id: optionalId() });
const coverSchema = z.object({ day: isoDate(), lesson_id: requiredId(), teacher_id: requiredId() });

const router = Router();

router.get("/periods", async (_req, res) => {
  res.json(await timetable.periods());
});

router.put("/periods", validate(periodsSchema), async (req, res) => {
  const saved = await timetable.savePeriods(req.body.periods, { confirm: req.body.confirm });
  await audit(req, "timetable.periods", { details: { periods: saved.length } });
  res.json(saved);
});

// The signed-in teacher's own lessons on a day (default today).
router.get("/my-day", async (req, res) => {
  const { day } = parseQuery(z.object({ day: optionalDate() }), req.query);
  if (!req.user.teacherId) return res.json(null); // not a teacher's account
  res.json(await timetable.teacherDay(req.user.teacherId, day || undefined));
});

// GET /timetable?classroom_id= or ?teacher_id=: one class's or teacher's week.
router.get("/", async (req, res) => {
  const { classroom_id, teacher_id } = parseQuery(weekQuery, req.query);
  if (Boolean(classroom_id) === Boolean(teacher_id)) {
    throw createError(400, "Choose a class or a teacher", "VALIDATION_ERROR");
  }
  if (classroom_id) assertClassAccess(req, classroom_id);
  else if (teacher_id !== req.user.teacherId && !hasPermission(req, "teachers:read")) {
    throw createError(403, "You can only see your own timetable", "FORBIDDEN");
  }
  res.json(await timetable.week({ classroom_id, teacher_id }));
});

// Teachers with nothing in a period, for the person filling in the timetable.
router.get("/free", requirePermission("teachers:read"), async (req, res) => {
  res.json(await timetable.freeTeachers(parseQuery(freeQuery, req.query)));
});

router.put("/lessons", validate(lessonSchema), async (req, res) => {
  res.json(await timetable.setLesson(req.body));
});

router.delete("/lessons/:id", async (req, res) => {
  await timetable.removeLesson(idParam(req));
  res.json({ success: true });
});

router.post("/copy-day", validate(copySchema), async (req, res) => {
  res.json(await timetable.copyDay(req.body));
});

// With teacher_id: that teacher's lessons on the day and who could take them. Without: all cover that day.
router.get("/cover", requirePermission("teachers:read"), async (req, res) => {
  const { day, teacher_id } = parseQuery(coverQuery, req.query);
  const date = day || schoolToday();
  res.json(teacher_id ? await timetable.coverPlan({ day: date, teacher_id }) : await timetable.coverOn(date));
});

router.post("/cover", requirePermission("teachers:read"), validate(coverSchema), async (req, res) => {
  const cover = await timetable.assignCover(req.body, req.user.id);
  await audit(req, "timetable.cover", {
    entityType: "cover",
    entityId: cover.id,
    details: { day: cover.day, teacher: cover.teacher_name, class: cover.class_name },
  });
  res.status(201).json(cover);
});

router.delete("/cover/:id", requirePermission("teachers:read"), async (req, res) => {
  await timetable.removeCover(idParam(req));
  res.json({ success: true });
});

export default router;
