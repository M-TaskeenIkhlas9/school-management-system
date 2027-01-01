// The school calendar (school days, holidays) and what follows it: automations, the morning briefing,
// and the "leave" attendance mark. *_test database only.
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test-secret-that-is-long-enough-for-config-check";
process.env.DB_NAME = process.env.DB_NAME || "school_management_test";
process.env.SCHOOL_DAYS = "1,2,3,4,5";
process.env.SCHOOL_TIMEZONE = "Asia/Karachi";

if (!process.env.DB_NAME.endsWith("_test")) {
  throw new Error(`Refusing to run destructive tests against "${process.env.DB_NAME}" — DB_NAME must end with _test`);
}

let request;
let pool;
let automations;
let calendar;
let attendance;
let buildBriefing;
let loadUserContext;
let schoolToday;
let refreshSchool;
const tokens = {};
const ids = {};

const as = (role) => ({ Authorization: `Bearer ${tokens[role]}` });
const shift = (day, n) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
/** The next date on a weekday (0 = Sunday), at least a week away. */
const nextWeekday = (weekday) => {
  let day = shift(schoolToday(), 7);
  while (new Date(`${day}T00:00:00Z`).getUTCDay() !== weekday) day = shift(day, 1);
  return day;
};

async function clean() {
  await pool.query("DELETE FROM school_holidays");
  await pool.query("UPDATE school_settings SET school_days = NULL WHERE id = 1");
  await pool.query("DELETE FROM automations");
  await refreshSchool();
}

beforeAll(async () => {
  const supertest = (await import("supertest")).default;
  request = supertest((await import("../src/app.js")).default);
  pool = (await import("../src/db/pool.js")).default;
  automations = await import("../src/modules/automations/automations.service.js");
  calendar = await import("../src/modules/calendar/calendar.service.js");
  attendance = await import("../src/modules/attendance/attendance.service.js");
  ({ buildBriefing } = await import("../src/modules/whatsapp-bot/briefing.js"));
  ({ loadUserContext } = await import("../src/middleware/auth.js"));
  ({ schoolToday } = await import("../src/config/env.js"));
  ({ refreshSchool } = await import("../src/modules/settings/school.js"));
  const { createUser, ensureDefaultPrincipal } = await import("../src/modules/auth/auth.service.js");

  await pool.query("DELETE FROM users WHERE email LIKE '%@calendar.test'");
  await pool.query("DELETE FROM students WHERE last_name = 'Calendar'");
  await pool.query("DELETE FROM classrooms WHERE name LIKE 'Calendar %'");
  await ensureDefaultPrincipal();
  await createUser({ username: "Cal Teacher", email: "t@calendar.test", password: "password123", role: "teacher" });
  for (const [role, email, password] of [
    ["principal", "admin@school.com", "admin123"],
    ["teacher", "t@calendar.test", "password123"],
  ]) {
    const res = await request.post("/auth/login").send({ email, password });
    tokens[role] = res.body.token;
    ids[role] = res.body.user.id;
  }
  [{ insertId: ids.room }] = await pool.query("INSERT INTO classrooms (name, grade) VALUES ('Calendar 5', '5')");
  for (const first of ["Ali", "Sara", "Omar"]) {
    const [{ insertId }] = await pool.query("INSERT INTO students (first_name, last_name) VALUES (?, 'Calendar')", [
      first,
    ]);
    await pool.query("INSERT INTO enrollments (student_id, classroom_id) VALUES (?, ?)", [insertId, ids.room]);
    ids[first] = insertId;
  }
});

beforeEach(clean);

afterAll(async () => {
  await clean();
  await pool.query("DELETE FROM users WHERE email LIKE '%@calendar.test'");
  await pool.query("DELETE FROM students WHERE last_name = 'Calendar'");
  await pool.query("DELETE FROM classrooms WHERE name LIKE 'Calendar %'");
  await pool.end();
});

describe("holidays", () => {
  it("lets the office keep them and everyone read them", async () => {
    const day = nextWeekday(3);
    const added = await request
      .post("/calendar/holidays")
      .set(as("principal"))
      .send({ name: "Eid ul Fitr", starts_on: day, ends_on: shift(day, 2) });
    expect(added.status).toBe(201);
    expect(added.body).toMatchObject({ name: "Eid ul Fitr", starts_on: day, ends_on: shift(day, 2) });

    const seen = await request.get("/calendar").set(as("teacher"));
    expect(seen.body.holidays).toHaveLength(1);
    expect(seen.body.school_days).toEqual([1, 2, 3, 4, 5]);
    expect(
      (await request.post("/calendar/holidays").set(as("teacher")).send({ name: "x", starts_on: day })).status
    ).toBe(403);

    const moved = await request
      .put(`/calendar/holidays/${added.body.id}`)
      .set(as("principal"))
      .send({ ends_on: shift(day, 3) });
    expect(moved.body).toMatchObject({ starts_on: day, ends_on: shift(day, 3) });
    await request.delete(`/calendar/holidays/${added.body.id}`).set(as("principal")).expect(200);
    expect((await request.get("/calendar").set(as("teacher"))).body.holidays).toEqual([]);
  });

  it("refuses dates that are backwards or don't exist", async () => {
    const send = (body) =>
      request
        .post("/calendar/holidays")
        .set(as("principal"))
        .send({ name: "x", ...body });
    expect((await send({ starts_on: "2027-03-20", ends_on: "2027-03-19" })).status).toBe(400);
    const unreal = await send({ starts_on: "2027-02-31" });
    expect(unreal.status).toBe(400);
    expect(unreal.body.details[0]).toMatch(/not a real date/);
  });

  it("knows why the school is closed", async () => {
    const wednesday = nextWeekday(3);
    await calendar.addHoliday({ name: "Founder's Day", starts_on: wednesday }, null);
    expect(await calendar.closedReason(wednesday)).toBe("Founder's Day");
    expect(await calendar.closedReason(shift(wednesday, 1))).toBeNull();
    expect(await calendar.closedReason(nextWeekday(0))).toBe("Sunday");
  });

  it("adds the year's national holidays once, keeping days already there", async () => {
    await calendar.addHoliday({ name: "Spring break", starts_on: "2027-03-20", ends_on: "2027-03-28" }, null);
    const first = await request.post("/calendar/holidays/national").set(as("principal")).send({ year: 2027 });
    expect(first.body.added.map((h) => h.name)).toContain("Independence Day");
    expect(first.body.added.map((h) => h.name)).not.toContain("Pakistan Day"); // inside the break
    const again = await request.post("/calendar/holidays/national").set(as("principal")).send({ year: 2027 });
    expect(again.body.added).toEqual([]);
  });
});

describe("automations follow the calendar", () => {
  const rule = {
    name: "Absence alert",
    kind: "absence_today",
    schedule: { frequency: "school_days", time: "11:00" },
    options: {},
    mode: "approve",
  };
  const createRule = async () => (await request.post("/automations").set(as("principal")).send(rule)).body;
  const onlyRule = async () => (await request.get("/automations").set(as("principal"))).body[0];
  const dayOf = (date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date(date));

  it("moves the next run when a holiday is added and back when it is removed", async () => {
    const before = dayOf((await createRule()).next_run_at);
    // Close the school for 60 days (a summer break), starting with the day it would have run.
    const holiday = (
      await request
        .post("/calendar/holidays")
        .set(as("principal"))
        .send({ name: "Summer break", starts_on: before, ends_on: shift(before, 60) })
    ).body;
    expect(dayOf((await onlyRule()).next_run_at) > shift(before, 60)).toBe(true);

    await request.delete(`/calendar/holidays/${holiday.id}`).set(as("principal"));
    expect(dayOf((await onlyRule()).next_run_at)).toBe(before);
  });

  it("follows the school's own days, e.g. open only on Saturday", async () => {
    await createRule();
    await request
      .put("/calendar/school-days")
      .set(as("principal"))
      .send({ school_days: [6] })
      .expect(200);
    expect(new Date(`${dayOf((await onlyRule()).next_run_at)}T00:00:00Z`).getUTCDay()).toBe(6);
    const none = await request.put("/calendar/school-days").set(as("principal")).send({ school_days: [] });
    expect(none.status).toBe(400);
  });

  it("skips a rule that is already due on a day the school is closed", async () => {
    const created = await createRule();
    await calendar.addHoliday({ name: "Eid", starts_on: schoolToday() }, null);
    await pool.query("UPDATE automations SET next_run_at = NOW() - INTERVAL 1 MINUTE WHERE id = ?", [created.id]);
    const [ran] = await automations.runDueAutomations();
    expect(ran).toMatchObject({ status: "skipped", note: "The school is closed today (Eid)." });
  });
});

describe("the morning briefing", () => {
  it("says the school is closed instead of listing unmarked classes", async () => {
    await calendar.addHoliday({ name: "Eid", starts_on: schoolToday() }, null);
    const { text, summary } = await buildBriefing(await loadUserContext(ids.principal));
    expect(text).toContain("The school is closed today (Eid).");
    expect(text).not.toContain("classes marked");
    expect(summary[1]).toContain("closed today (Eid)");
  });
});

describe("leave", () => {
  const save = (day, marks) =>
    request
      .post("/attendance/register")
      .set(as("principal"))
      .send({
        classroom_id: ids.room,
        day,
        entries: Object.entries(marks).map(([name, status]) => ({ student_id: ids[name], status })),
      });

  it("is not an absence: no effect on the rate, and it ends an absence streak", async () => {
    const today = schoolToday();
    await save(shift(today, -4), { Ali: "present", Sara: "absent", Omar: "absent" });
    await save(shift(today, -3), { Ali: "leave", Sara: "absent", Omar: "absent" });
    const last = await save(shift(today, -2), { Ali: "leave", Sara: "absent", Omar: "leave" });
    expect(last.body).toMatchObject({ present: 0, absent: 1, leave: 2 });

    expect(await attendance.getStudentRate(ids.Ali)).toBe(100);
    expect(await attendance.getStudentRate(ids.Omar)).toBe(0);
    const streaks = await attendance.getConsecutiveAbsent(3);
    const mine = streaks.filter((s) => [ids.Ali, ids.Sara, ids.Omar].includes(s.student_id));
    expect(mine).toEqual([{ student_id: ids.Sara, absent_streak: 3 }]);

    const summary = (await request.get("/attendance/summary").set(as("principal"))).body;
    // 1 present out of 6 marks that count (5 absent); the 3 leave marks are left out.
    expect(summary.by_class.find((c) => c.classroom_id === ids.room).rate).toBe(17);
  });

  it("can be prepared through the assistant, one mark per student", async () => {
    const { propose } = await import("../src/agent/actions/actions.service.js");
    const req = { user: await loadUserContext(ids.principal) };
    const spec = { classroom_id: ids.room, absent: ["Sara"], leave: ["Omar"] };
    const action = await propose("mark_attendance", spec, { req });
    expect(action.summary).toMatch(/1 present, 1 absent, 1 on leave/);
    expect(action.preview.leave_names).toEqual(["Omar Calendar"]);
    await expect(propose("mark_attendance", { ...spec, leave: ["Sara"] }, { req })).rejects.toThrow(/only one mark/);
  });
});

describe("first start", () => {
  it("creates the principal even when demo staff were added first", async () => {
    const { ensureDefaultPrincipal } = await import("../src/modules/auth/auth.service.js");
    // `npm run seed` runs before the first start, so staff exist but no principal does.
    await pool.query("UPDATE users SET role = 'admin', email = 'old@calendar.test' WHERE id = ?", [ids.principal]);
    await pool.query("UPDATE users SET role = 'admin' WHERE role = 'principal'");
    await ensureDefaultPrincipal();
    await ensureDefaultPrincipal(); // and only once
    const [rows] = await pool.query("SELECT id, email FROM users WHERE role = 'principal'");
    // Put the original account back: other test files share this database.
    await pool.query("UPDATE users SET email = CONCAT(id, '@calendar.test') WHERE email = 'admin@school.com'");
    await pool.query("UPDATE users SET role = 'principal', email = 'admin@school.com' WHERE id = ?", [ids.principal]);
    expect(rows).toEqual([{ id: expect.any(Number), email: "admin@school.com" }]);
    expect(rows[0].id).not.toBe(ids.principal);
  });
});
