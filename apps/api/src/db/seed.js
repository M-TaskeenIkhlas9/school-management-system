/**
 * Demo data for local development: a small school with two classes, six teachers, a full timetable,
 * students (guardian emails on the reserved example.com domain, no phone numbers, so nothing can
 * reach a real person), fees (some overdue), attendance and results with subject marks.
 *
 * Usage: npm run seed   — refuses to run if any students already exist.
 */
import "dotenv/config";
import { fileURLToPath } from "node:url";
import pool from "./pool.js";
import { schoolToday } from "../config/env.js";
import { calcGrade } from "../modules/results/results.service.js";
import { createUser } from "../modules/auth/auth.service.js";
import { addNationalHolidays, weekdayOf } from "../modules/calendar/calendar.service.js";
import { refreshSchool, school } from "../modules/settings/school.js";

const daysAgo = (n) => {
  const d = new Date(`${schoolToday()}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};

/** The last n days the school was open, newest first (not today: nothing is marked yet). */
function lastSchoolDays(n) {
  const days = [];
  for (let back = 1; days.length < n; back++) {
    if (school().school_days.includes(weekdayOf(daysAgo(back)))) days.push(daysAgo(back));
  }
  return days;
}

const CLASSES = [
  { name: "Class 5", grade: "5", section: "A", bornYearsAgo: 11 },
  { name: "Class 6", grade: "6", section: "A", bornYearsAgo: 12 },
];

// One teacher per subject. [first, last, subject, topics, marks above or below the student's average]
const TEACHERS = [
  ["Sara", "Ahmed", "Mathematics", "Fractions, Decimals, Geometry basics", 5],
  ["Bilal", "Khan", "Science", "Living things, Matter, Forces and motion", -6],
  ["Ayesha", "Raza", "English", "Reading, Grammar, Letter writing", -3],
  ["Nadia", "Malik", "Urdu", "Nazm, Kahani, Qawaid", 2],
  ["Imran", "Yousaf", "Islamiat", "Seerat-un-Nabi, Ibadat, Akhlaq", 4],
  ["Hina", "Qureshi", "Computer Science", "Word processing, Internet safety, Scratch", -2],
];

// [name, starts, ends, is_break]
const PERIODS = [
  ["Period 1", "08:00", "08:40", 0],
  ["Period 2", "08:40", "09:20", 0],
  ["Period 3", "09:20", "10:00", 0],
  ["Period 4", "10:00", "10:40", 0],
  ["Break", "10:40", "11:10", 1],
  ["Period 5", "11:10", "11:50", 0],
  ["Period 6", "11:50", "12:30", 0],
  ["Period 7", "12:30", "13:10", 0],
  ["Period 8", "13:10", "13:50", 0],
];

// [first, last, gender, roll, guardian, email|null, classIndex, feeProfile, attendanceProfile, average per term]
const STUDENTS = [
  ["Ali", "Hassan", "male", "R-501", "Hassan Ali", "hassan.ali@example.com", 0, "overdue2", "good", [78, 82]],
  ["Fatima", "Noor", "female", "R-502", "Noor Ahmed", "noor.ahmed@example.com", 0, "paid", "leave", [91, 88]],
  ["Usman", "Tariq", "male", "R-503", "Tariq Mehmood", "tariq.m@example.com", 0, "overdue1", "poor", [45, 48]],
  ["Zainab", "Iqbal", "female", "R-504", "Iqbal Shah", null, 0, "overdue1", "good", [67, 70]],
  ["Hamza", "Saeed", "male", "R-601", "Saeed Akhtar", "saeed.akhtar@example.com", 1, "partial", "streak", [55, 52]],
  ["Maryam", "Javed", "female", "R-602", "Javed Iqbal", "javed.iqbal@example.com", 1, "paid", "good", [84, 86]],
  ["Ahmed", "Raza", "male", "R-603", "Raza Khan", "raza.khan@example.com", 1, "upcoming", "poor", [38, 42]],
];

// Each fee: [due in days (negative = ahead), share paid]
const FEES = {
  paid: [
    [40, 1],
    [10, 1],
  ],
  overdue1: [
    [40, 1],
    [10, 0],
  ],
  overdue2: [
    [40, 0],
    [10, 0],
  ],
  partial: [
    [40, 1],
    [10, 0.4],
  ],
  upcoming: [
    [40, 1],
    [-10, 0],
  ],
};

/** A student's mark on the n-th last school day (1 = the most recent). */
const markOn = (profile, n) => {
  if (profile === "poor" && n % 2 === 0) return "absent";
  if (profile === "streak" && n <= 3) return "absent";
  if (profile === "leave" && (n === 4 || n === 5)) return "leave";
  if (profile === "good" && n === 7) return "late";
  return "present";
};

async function insert(conn, table, row) {
  const [result] = await conn.query("INSERT INTO ?? SET ?", [table, row]);
  return result.insertId;
}

async function seedTimetable(conn, classIds, teacherIds) {
  const periodIds = [];
  for (const [name, starts_at, ends_at, is_break] of PERIODS) {
    const id = await insert(conn, "timetable_periods", { name, starts_at, ends_at, is_break });
    if (!is_break) periodIds.push(id);
  }
  // Both classes go round the six teachers, three apart, so nobody is in two places at once.
  for (const weekday of school().school_days) {
    for (const [p, period_id] of periodIds.entries()) {
      for (const [c, classroom_id] of classIds.entries()) {
        const t = (p + weekday + c * 3) % TEACHERS.length;
        await insert(conn, "timetable_lessons", {
          classroom_id,
          weekday,
          period_id,
          subject: TEACHERS[t][2],
          teacher_id: teacherIds[t],
        });
      }
    }
  }
}

async function seedStudent(conn, student, index, classIds, schoolDays) {
  const [first, last, gender, roll, guardian, email, classIdx, fee, attendance, averages] = student;
  const room = CLASSES[classIdx];
  const classroom_id = classIds[classIdx];
  const joined = daysAgo(90);
  const student_id = await insert(conn, "students", {
    first_name: first,
    last_name: last,
    roll_number: roll,
    gr_number: String(index + 1),
    gender,
    date_of_birth: `${Number(joined.slice(0, 4)) - room.bornYearsAgo}-0${(index % 9) + 1}-12`,
    father_name: guardian,
    admission_date: joined,
    admission_class: room.name,
  });
  const guardian_id = await insert(conn, "guardians", {
    full_name: guardian,
    email,
    preferred_channel: "email",
    consent_email: email ? 1 : 0,
    consent_updated_at: new Date(),
  });
  await insert(conn, "student_guardians", { student_id, guardian_id, is_primary: 1 });
  await insert(conn, "enrollments", { student_id, classroom_id, start_date: joined });

  const monthly = school().currency === "PKR" ? 4500 : 150;
  for (const [dueAgo, share] of FEES[fee]) {
    const due_date = daysAgo(dueAgo);
    const amount_paid = monthly * share;
    const fee_id = await insert(conn, "fee_ledgers", {
      student_id,
      month: due_date.slice(0, 7),
      due_date,
      amount_due: monthly,
      amount_paid,
      status: share === 1 ? "paid" : share ? "partial" : "pending",
      paid_date: share === 1 ? due_date : null,
    });
    if (amount_paid) await insert(conn, "fee_payments", { fee_id, amount: amount_paid, paid_on: due_date });
  }

  for (const [i, day] of schoolDays.entries()) {
    await insert(conn, "attendance", { student_id, classroom_id, day, status: markOn(attendance, i + 1) });
  }

  for (const [i, percentage] of averages.entries()) {
    const result_id = await insert(conn, "result_cards", {
      student_id,
      classroom_id,
      term: `Term ${i + 1}`,
      total_score: percentage * TEACHERS.length,
      percentage,
      grade: calcGrade(percentage),
    });
    // The subject marks add up to the average: the differences in TEACHERS cancel out.
    for (const [position, [, , subject, , difference]] of TEACHERS.entries()) {
      await insert(conn, "result_subjects", {
        result_id,
        subject,
        obtained: percentage + difference,
        total: 100,
        position,
      });
    }
  }
}

export async function seed() {
  const [[{ count }]] = await pool.query("SELECT COUNT(*) AS count FROM students");
  if (count > 0) {
    console.log(`[seed] ${count} students already exist — skipping (seed only runs on an empty database).`);
    return;
  }
  await refreshSchool(); // school days and currency

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const year = Number(schoolToday().slice(0, 4));
    const academic_year = `${year}-${String(year + 1).slice(2)}`;

    const classIds = [];
    for (const { name, grade, section } of CLASSES) {
      const classroom_id = await insert(conn, "classrooms", { name, grade, section, academic_year });
      classIds.push(classroom_id);
      for (const [, , subject, topics] of TEACHERS) {
        await insert(conn, "curriculum_items", { classroom_id, subject, topics });
      }
    }

    const teacherIds = [];
    for (const [first_name, last_name, subject] of TEACHERS) {
      const email = `${first_name}.${last_name}@example.com`.toLowerCase();
      teacherIds.push(
        await insert(conn, "teachers", { first_name, last_name, subject, email, joining_date: daysAgo(400) })
      );
    }

    // A school that has already set up its own periods keeps them.
    const [[{ periods }]] = await conn.query("SELECT COUNT(*) AS periods FROM timetable_periods");
    if (!periods) await seedTimetable(conn, classIds, teacherIds);

    const schoolDays = lastSchoolDays(10);
    for (const [index, student] of STUDENTS.entries()) await seedStudent(conn, student, index, classIds, schoolDays);

    await conn.commit();
    await addNationalHolidays(year, null);
    console.log(
      `[seed] Inserted ${CLASSES.length} classes, ${TEACHERS.length} teachers and ${STUDENTS.length} students with a timetable, fees, attendance and results.`
    );
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

/**
 * Development-only accounts for trying each role: accountant, admin and a teacher
 * linked to the first teacher record and assigned to the first class.
 * Created only if missing; never in production.
 */
export async function seedDemoUsers() {
  if (process.env.NODE_ENV === "production") return;
  const password = process.env.DEMO_USER_PASSWORD || "password123";
  const [[teacher]] = await pool.query("SELECT id FROM teachers WHERE is_active = 1 ORDER BY id LIMIT 1");
  const [[firstClass]] = await pool.query("SELECT id, name FROM classrooms WHERE is_active = 1 ORDER BY id LIMIT 1");

  const accounts = [
    { username: "Demo Accountant", email: "accountant@school.test", role: "accountant" },
    { username: "Demo Admin", email: "office@school.test", role: "admin" },
    ...(teacher
      ? [{ username: "Demo Teacher", email: "teacher@school.test", role: "teacher", teacher_id: teacher.id }]
      : []),
  ];
  for (const account of accounts) {
    const [[existing]] = await pool.query("SELECT id FROM users WHERE email = ?", [account.email]);
    if (existing) continue;
    await createUser({ ...account, password });
    console.log(`[seed] demo ${account.role}: ${account.email} / ${password}`);
  }
  if (teacher && firstClass) {
    await pool.query("INSERT IGNORE INTO teacher_classes (teacher_id, classroom_id) VALUES (?, ?)", [
      teacher.id,
      firstClass.id,
    ]);
    console.log(`[seed] demo teacher assigned to ${firstClass.name}`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  seed()
    .then(seedDemoUsers)
    .catch((err) => {
      console.error("[seed] failed:", err.message);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}
