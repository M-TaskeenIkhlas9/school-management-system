// The timetable: periods, lessons without double bookings, cover for an absent teacher, who may see
// what, and the assistant's timetable tools. *_test database only.
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test-secret-that-is-long-enough-for-config-check";
process.env.DB_NAME = process.env.DB_NAME || "school_management_test";
process.env.SCHOOL_DAYS = "1,2,3,4,5";

if (!process.env.DB_NAME.endsWith("_test")) {
  throw new Error(`Refusing to run destructive tests against "${process.env.DB_NAME}" — DB_NAME must end with _test`);
}

let request;
let pool;
let schoolToday;
let loadUserContext;
let getTool;
let createUser;
const tokens = {};
const ids = {};
let P; // periods by name

const MON = 1;
const TUE = 2;
const as = (role) => ({ Authorization: `Bearer ${tokens[role]}` });
const shift = (day, n) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const nextMonday = () => {
  let day = shift(schoolToday(), 1);
  while (new Date(`${day}T00:00:00Z`).getUTCDay() !== MON) day = shift(day, 1);
  return day;
};
const lesson = (room, weekday, period, subject, teacher, role = "principal") =>
  request
    .put("/timetable/lessons")
    .set(as(role))
    .send({
      classroom_id: ids[room],
      weekday,
      period_id: P[period],
      subject,
      teacher_id: teacher ? ids[teacher] : null,
    });
const week = async (query, role = "principal") => (await request.get(`/timetable?${query}`).set(as(role))).body;
const ours = (teachers) => teachers.map((t) => t.name ?? t).filter((n) => n.endsWith("Timetable"));

async function clean() {
  await pool.query("DELETE FROM users WHERE email LIKE '%@timetable.test'");
  await pool.query("DELETE FROM timetable_periods"); // lessons and cover go with them
  await pool.query("DELETE FROM teachers WHERE last_name = 'Timetable'");
  await pool.query("DELETE FROM classrooms WHERE name LIKE 'Timetable %'");
  await pool.query("DELETE FROM school_holidays");
}

beforeAll(async () => {
  const supertest = (await import("supertest")).default;
  request = supertest((await import("../src/app.js")).default);
  pool = (await import("../src/db/pool.js")).default;
  ({ schoolToday } = await import("../src/config/env.js"));
  ({ loadUserContext } = await import("../src/middleware/auth.js"));
  ({ getTool } = await import("../src/agent/tools/registry.js"));
  const authService = await import("../src/modules/auth/auth.service.js");
  ({ createUser } = authService);
  await clean();
  await authService.ensureDefaultPrincipal();
});

beforeEach(async () => {
  await clean();
  for (const [key, name] of [
    ["five", "Timetable 5"],
    ["six", "Timetable 6"],
  ]) {
    [{ insertId: ids[key] }] = await pool.query("INSERT INTO classrooms (name, grade) VALUES (?, ?)", [name, key]);
  }
  for (const first of ["Sara", "Bilal", "Ayesha"]) {
    [{ insertId: ids[first] }] = await pool.query(
      "INSERT INTO teachers (first_name, last_name, subject) VALUES (?, 'Timetable', 'Maths')",
      [first]
    );
  }
  await pool.query("INSERT INTO teacher_classes (teacher_id, classroom_id) VALUES (?, ?)", [ids.Sara, ids.five]);
  const password = "password123";
  await createUser({
    username: "Sara",
    email: "sara@timetable.test",
    password,
    role: "teacher",
    teacher_id: ids.Sara,
  });
  await createUser({ username: "Acc", email: "acc@timetable.test", password, role: "accountant" });
  for (const [role, email, pass] of [
    ["principal", "admin@school.com", "admin123"],
    ["teacher", "sara@timetable.test", password],
    ["accountant", "acc@timetable.test", password],
  ]) {
    const res = await request.post("/auth/login").send({ email, password: pass });
    tokens[role] = res.body.token;
    ids[`${role}User`] = res.body.user.id;
  }
  const saved = await request
    .put("/timetable/periods")
    .set(as("principal"))
    .send({
      periods: [
        { name: "Period 1", starts_at: "08:00", ends_at: "08:40" },
        { name: "Period 2", starts_at: "08:40", ends_at: "09:20" },
        { name: "Break", starts_at: "09:20", ends_at: "09:40", is_break: true },
        { name: "Period 3", starts_at: "09:40", ends_at: "10:20" },
      ],
    });
  P = Object.fromEntries(saved.body.map((p) => [p.name, p.id]));
});

afterAll(async () => {
  await clean();
  await pool.end();
});

describe("periods", () => {
  const put = (periods, extra = {}) =>
    request
      .put("/timetable/periods")
      .set(as("principal"))
      .send({ periods, ...extra });

  it("refuses overlapping or backwards times", async () => {
    const overlap = await put([
      { name: "A", starts_at: "08:00", ends_at: "08:40" },
      { name: "B", starts_at: "08:30", ends_at: "09:00" },
    ]);
    expect(overlap.status).toBe(400);
    expect(overlap.body.error).toBe("A and B overlap");
    expect((await put([{ name: "A", starts_at: "09:00", ends_at: "08:00" }])).status).toBe(400);
    expect((await put([{ name: "A", starts_at: "25:00", ends_at: "26:00" }])).status).toBe(400);
  });

  it("keeps lessons when a period moves, and asks before deleting any", async () => {
    await lesson("five", MON, "Period 3", "English", "Sara");
    const lessons = async () => (await week(`classroom_id=${ids.five}`)).lessons.length;
    const now = (await request.get("/timetable/periods").set(as("principal"))).body;
    const later = now.map((p) => (p.name === "Period 3" ? { ...p, starts_at: "09:45", ends_at: "10:25" } : p));
    expect((await put(later)).status).toBe(200);
    expect(await lessons()).toBe(1);

    const without = later.filter((p) => p.name !== "Period 3");
    const warned = await put(without);
    expect(warned.status).toBe(409);
    expect(warned.body).toMatchObject({ code: "LESSONS_AFFECTED", error: "This removes 1 lesson from the timetable" });
    expect(await lessons()).toBe(1);
    expect((await put(without, { confirm: true })).status).toBe(200);
    expect(await lessons()).toBe(0);
  });
});

describe("lessons", () => {
  it("never double books a teacher, and says where they are", async () => {
    expect((await lesson("five", MON, "Period 1", "Maths", "Sara")).status).toBe(200);
    const clash = await lesson("six", MON, "Period 1", "Maths", "Sara");
    expect(clash.status).toBe(409);
    expect(clash.body.error).toBe("Sara Timetable already teaches Maths to Timetable 5 in Period 1 on Monday");
    expect((await lesson("six", TUE, "Period 1", "Maths", "Sara")).status).toBe(200);
  });

  it("holds when two classes ask for the same teacher at the same moment", async () => {
    for (let i = 0; i < 10; i++) {
      await pool.query("DELETE FROM timetable_lessons");
      const results = await Promise.all([
        lesson("five", MON, "Period 2", "Maths", "Bilal"),
        lesson("six", MON, "Period 2", "Maths", "Bilal"),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    }
  });

  it("replaces a period's lesson rather than adding a second", async () => {
    await lesson("five", MON, "Period 1", "Maths", "Sara");
    await lesson("five", MON, "Period 1", "Urdu", null);
    const { lessons } = await week(`classroom_id=${ids.five}`);
    expect(lessons).toHaveLength(1);
    expect(lessons[0]).toMatchObject({ subject: "Urdu", teacher_id: null, teacher_name: null });
  });

  it("refuses breaks and days the school is closed", async () => {
    expect((await lesson("five", MON, "Break", "Maths", null)).body.code).toBe("PERIOD_IS_BREAK");
    expect((await lesson("five", 0, "Period 1", "Maths", null)).body.code).toBe("SCHOOL_CLOSED");
  });

  it("copies a day without overwriting lessons or double booking", async () => {
    await lesson("five", MON, "Period 1", "Maths", "Sara");
    await lesson("five", MON, "Period 2", "English", "Bilal");
    await lesson("five", TUE, "Period 1", "Science", "Ayesha"); // already filled
    await lesson("six", TUE, "Period 2", "English", "Bilal"); // Bilal is busy then
    const res = await request
      .post("/timetable/copy-day")
      .set(as("principal"))
      .send({ classroom_id: ids.five, from: MON, to: [TUE] });
    expect(res.body).toEqual({ copied: 1, without_teacher: 1 });
    const tuesday = (await week(`classroom_id=${ids.five}`)).lessons.filter((l) => l.weekday === TUE);
    expect(tuesday.map((l) => [l.subject, l.teacher_name])).toEqual([
      ["Science", "Ayesha Timetable"],
      ["English", null],
    ]);
  });

  it("frees teachers when a class closes, and keeps lessons when a teacher leaves", async () => {
    await lesson("five", MON, "Period 1", "Maths", "Sara");
    await request.delete(`/classrooms/${ids.five}`).set(as("principal")).expect(200);
    expect((await lesson("six", MON, "Period 1", "Maths", "Sara")).status).toBe(200);
    await request.delete(`/teachers/${ids.Sara}`).set(as("principal")).expect(200);
    const { lessons } = await week(`classroom_id=${ids.six}`);
    expect(lessons[0]).toMatchObject({ subject: "Maths", teacher_id: null });
  });
});

describe("who may see and change it", () => {
  it("limits a teacher to their own timetable and their classes", async () => {
    await lesson("five", MON, "Period 1", "Maths", "Sara");
    expect((await week(`teacher_id=${ids.Sara}`, "teacher")).lessons).toHaveLength(1);
    expect((await week(`classroom_id=${ids.five}`, "teacher")).lessons).toHaveLength(1);
    for (const path of [
      `/timetable?classroom_id=${ids.six}`,
      `/timetable?teacher_id=${ids.Bilal}`,
      "/timetable/cover",
    ]) {
      expect((await request.get(path).set(as("teacher"))).status).toBe(403);
    }
    expect((await lesson("five", MON, "Period 2", "Maths", "Sara", "teacher")).status).toBe(403);
    expect((await request.get(`/timetable?teacher_id=${ids.Sara}`).set(as("accountant"))).status).toBe(403);
  });
});

describe("cover", () => {
  const plan = async (day, teacher = "Sara") =>
    (await request.get(`/timetable/cover?day=${day}&teacher_id=${ids[teacher]}`).set(as("principal"))).body;
  const assign = (day, lessonId, teacher) =>
    request.post("/timetable/cover").set(as("principal")).send({ day, lesson_id: lessonId, teacher_id: ids[teacher] });

  it("suggests only teachers who are really free, and books them once", async () => {
    const day = nextMonday();
    await lesson("five", MON, "Period 1", "Maths", "Sara");
    await lesson("five", MON, "Period 2", "Maths", "Sara");
    await lesson("six", MON, "Period 1", "English", "Bilal"); // Bilal is busy in period 1
    const before = await plan(day);
    expect(before.lessons.map((l) => ours(l.free))).toEqual([
      ["Ayesha Timetable"],
      ["Ayesha Timetable", "Bilal Timetable"],
    ]);

    const [first, second] = before.lessons;
    expect((await assign(day, first.id, "Bilal")).body.code).toBe("TEACHER_BUSY");
    expect((await assign(day, first.id, "Ayesha")).status).toBe(201);
    expect((await assign(day, second.id, "Bilal")).status).toBe(201);

    const after = await plan(day);
    expect(after.lessons.map((l) => l.cover.teacher_name)).toEqual(["Ayesha Timetable", "Bilal Timetable"]);
    const list = (await request.get(`/timetable/cover?day=${day}`).set(as("principal"))).body;
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ away_name: "Sara Timetable", teacher_name: "Ayesha Timetable" });

    // The day of the teacher who is away.
    const mine = (await request.get(`/timetable/my-day?day=${day}`).set(as("teacher"))).body;
    expect(mine.lessons.map((l) => l.covered_by)).toEqual(["Ayesha Timetable", "Bilal Timetable"]);
  });

  it("doesn't suggest a teacher who is away themselves", async () => {
    const day = nextMonday();
    await lesson("five", MON, "Period 1", "Maths", "Sara");
    await lesson("six", MON, "Period 2", "English", "Bilal");
    await assign(day, (await plan(day, "Bilal")).lessons[0].id, "Ayesha"); // so Bilal is away
    expect(ours((await plan(day)).lessons[0].free)).toEqual(["Ayesha Timetable"]);
  });

  it("refuses the past, closed days and lessons on another weekday", async () => {
    await lesson("five", MON, "Period 1", "Maths", "Sara");
    const day = nextMonday();
    const { id } = (await plan(day)).lessons[0];
    expect((await assign(shift(day, -14), id, "Bilal")).status).toBe(400);
    expect((await assign(shift(day, 1), id, "Bilal")).status).toBe(400);
    await request.post("/calendar/holidays").set(as("principal")).send({ name: "Eid", starts_on: day });
    expect((await assign(day, id, "Bilal")).body.code).toBe("SCHOOL_CLOSED");
    expect(await plan(day)).toMatchObject({ closed: "Eid", lessons: [] });
  });

  it("warns when a new lesson would clash with cover already arranged", async () => {
    const day = nextMonday();
    await lesson("five", MON, "Period 1", "Maths", "Sara");
    await assign(day, (await plan(day)).lessons[0].id, "Ayesha");
    const clash = await lesson("six", MON, "Period 1", "English", "Ayesha");
    expect(clash.status).toBe(409);
    expect(clash.body.error).toContain(`covering another class in Period 1 on ${day}`);
    // Giving Ayesha the covered lesson itself is fine, and ends the cover.
    expect((await lesson("five", MON, "Period 1", "Maths", "Ayesha")).status).toBe(200);
    expect((await request.get(`/timetable/cover?day=${day}`).set(as("principal"))).body).toEqual([]);
  });
});

describe("the assistant's tools", () => {
  const run = async (name, input, role) => {
    const user = await loadUserContext(ids[`${role}User`]);
    return getTool(name).run(input, { user, req: { user } });
  };

  it("answers from the timetable with cover, inside the user's access", async () => {
    const day = nextMonday();
    await lesson("five", MON, "Period 1", "Maths", "Sara");
    const plan = (await request.get(`/timetable/cover?day=${day}&teacher_id=${ids.Sara}`).set(as("principal"))).body;
    await request
      .post("/timetable/cover")
      .set(as("principal"))
      .send({ day, lesson_id: plan.lessons[0].id, teacher_id: ids.Bilal });

    const room = await run("get_timetable", { class_name: "Timetable 5", date: day }, "principal");
    expect(room).toMatchObject({
      weekday: "Monday",
      lessons: [{ period: "Period 1", time: "08:00-08:40", subject: "Maths", covered_by: "Bilal Timetable" }],
    });
    const own = await run("get_timetable", { teacher_name: "sara timetable", date: day }, "teacher");
    expect(own.lessons).toHaveLength(1);
    await expect(run("get_timetable", { teacher_name: "Bilal", date: day }, "teacher")).rejects.toThrow(
      /own timetable/
    );
    await expect(run("get_timetable", { class_name: "Timetable 6", date: day }, "teacher")).rejects.toThrow(/No class/);

    const free = await run("find_free_teachers", { date: day, period: "1" }, "principal");
    expect(ours(free.periods[0].free)).toEqual(["Ayesha Timetable"]); // Sara is away, Bilal covers
  });

  it("says when the school is closed", async () => {
    const day = nextMonday();
    await request.post("/calendar/holidays").set(as("principal")).send({ name: "Eid", starts_on: day });
    expect(await run("get_school_calendar", { date: day }, "teacher")).toMatchObject({
      open: false,
      closed_because: "Eid",
      holidays: [{ name: "Eid", starts_on: day, ends_on: day }],
    });
    expect(await run("get_timetable", { class_name: "Timetable 5", date: day }, "principal")).toMatchObject({
      school_closed: "Eid",
      lessons: [],
    });
  });
});
