import { Router } from "express";
import { z } from "zod";
import * as calendar from "./calendar.service.js";
import { rescheduleSchoolDayRules } from "../automations/automations.service.js";
import { updateSchool } from "../settings/school.js";
import validate, { idParam, isoDate, optionalDate, parseQuery, requiredText } from "../../middleware/validate.js";
import { audit } from "../../lib/audit.js";

const holidaySchema = z.object({ name: requiredText(150), starts_on: isoDate(), ends_on: optionalDate() });
const daysSchema = z.object({ school_days: z.array(z.number().int().min(0).max(6)).min(1, "choose at least one day") });
const nationalSchema = z.object({ year: z.coerce.number().int().min(2020).max(2100) });
const rangeQuery = z.object({ from: optionalDate(), to: optionalDate() });

const router = Router();

// GET /calendar?from=&to=: school days, holidays, and whether the school is open today.
router.get("/", async (req, res) => {
  res.json(await calendar.overview(parseQuery(rangeQuery, req.query)));
});

// Every change moves automations that run "every school day" to their new next day.
router.put("/school-days", validate(daysSchema), async (req, res) => {
  const { school_days } = await updateSchool({ school_days: req.body.school_days }, req.user.id);
  await rescheduleSchoolDayRules();
  await audit(req, "calendar.school_days", { details: { school_days } });
  res.json({ school_days });
});

router.post("/holidays", validate(holidaySchema), async (req, res) => {
  const holiday = await calendar.addHoliday(req.body, req.user.id);
  await rescheduleSchoolDayRules();
  await audit(req, "calendar.holiday.add", { entityType: "holiday", entityId: holiday.id, details: holiday });
  res.status(201).json(holiday);
});

router.post("/holidays/national", validate(nationalSchema), async (req, res) => {
  const added = await calendar.addNationalHolidays(req.body.year, req.user.id);
  await rescheduleSchoolDayRules();
  await audit(req, "calendar.holiday.national", { details: { year: req.body.year, added: added.length } });
  res.status(201).json({ added });
});

router.put("/holidays/:id", validate(holidaySchema.partial()), async (req, res) => {
  const holiday = await calendar.updateHoliday(idParam(req), req.body);
  await rescheduleSchoolDayRules();
  await audit(req, "calendar.holiday.update", { entityType: "holiday", entityId: holiday.id, details: holiday });
  res.json(holiday);
});

router.delete("/holidays/:id", async (req, res) => {
  const holiday = await calendar.removeHoliday(idParam(req));
  await rescheduleSchoolDayRules();
  await audit(req, "calendar.holiday.remove", { entityType: "holiday", entityId: holiday.id, details: holiday });
  res.json({ success: true });
});

export default router;
