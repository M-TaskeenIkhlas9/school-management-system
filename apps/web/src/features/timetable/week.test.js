import { describe, expect, it } from "vitest";
import { addPeriod, nextPeriod, rankTeachers, subjectTone, usualDay, weekSummary } from "./week.js";

describe("timetable calculations", () => {
  it("gives the usual subjects six different colours, whatever the spelling of the letters", () => {
    const usual = ["Mathematics", "Science", "Urdu", "Computer Science", "English", "Islamiat"];
    expect(new Set(usual.map(subjectTone)).size).toBe(6);
    expect(subjectTone("  MATHEMATICS ")).toBe(subjectTone("Mathematics"));
    expect(subjectTone("Pakistan Studies")).toBe(subjectTone("pakistan studies"));
  });

  it("starts a usual day with eight periods and a break, without overlaps", () => {
    const day = usualDay();
    expect(day.filter((p) => !p.is_break)).toHaveLength(8);
    expect(day.at(-1)).toMatchObject({ name: "Period 8", starts_at: "13:10", ends_at: "13:50" });
    for (let i = 1; i < day.length; i++) expect(day[i].starts_at >= day[i - 1].ends_at).toBe(true);
  });

  it("adds a period as long as the last one, and never past midnight", () => {
    const list = addPeriod([{ name: "Period 1", starts_at: "08:00", ends_at: "08:35", is_break: false }]);
    expect(list[1]).toMatchObject({ name: "Period 2", starts_at: "08:35", ends_at: "09:10" });
    const late = addPeriod([{ name: "Period 1", starts_at: "22:00", ends_at: "23:30", is_break: false }]);
    expect(late[1].ends_at).toBe("23:59");
  });

  it("moves on to the next teaching period, skipping the break", () => {
    const periods = [
      { id: 1, is_break: false },
      { id: 2, is_break: true },
      { id: 3, is_break: false },
    ];
    expect(nextPeriod(periods, 1).id).toBe(3);
    expect(nextPeriod(periods, 3)).toBeNull();
  });

  it("counts filled periods and lessons without a teacher", () => {
    const week = {
      days: [1, 2],
      periods: [{ is_break: false }, { is_break: true }, { is_break: false }],
      lessons: [{ teacher_id: 1 }, { teacher_id: null }],
    };
    expect(weekSummary(week)).toEqual({ filled: 2, slots: 4, withoutTeacher: 1 });
  });

  it("suggests whoever teaches the subject first, then the lightest day", () => {
    const teachers = [
      { id: 1, name: "Bilal", subject: "Science", lessons_that_day: 1 },
      { id: 2, name: "Sara", subject: "mathematics", lessons_that_day: 6 },
      { id: 3, name: "Hina", subject: null, lessons_that_day: 0 },
    ];
    expect(rankTeachers(teachers, "Mathematics").map((t) => t.name)).toEqual(["Sara", "Hina", "Bilal"]);
    expect(rankTeachers(teachers, "").map((t) => t.teaches_it)).toEqual([false, false, false]);
  });
});
