import { describe, expect, it } from "vitest";
import { addDays, addMonths, holidayOn, monthGrid, openDays, weekdayOf } from "./dates.js";

describe("calendar dates", () => {
  it("moves over month, year and leap-day borders", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addMonths("2027-01", -1)).toBe("2026-12");
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(weekdayOf("2027-01-03")).toBe(0); // a Sunday
  });

  it("shows whole weeks from Monday to Sunday", () => {
    for (const month of ["2027-01", "2027-02", "2027-05", "2026-02"]) {
      const grid = monthGrid(month);
      expect(grid.length % 7).toBe(0);
      expect(weekdayOf(grid[0])).toBe(1);
      expect(weekdayOf(grid.at(-1))).toBe(0);
      expect(grid).toContain(`${month}-01`);
    }
    expect(monthGrid("2027-02")).toHaveLength(28); // starts on a Monday and ends on a Sunday
  });

  it("counts school days without weekends and holidays", () => {
    const calendar = {
      school_days: [1, 2, 3, 4, 5],
      holidays: [{ name: "Trip", starts_on: "2027-02-05", ends_on: "2027-02-08" }], // Friday to Monday
    };
    expect(openDays("2027-02", calendar)).toBe(18);
    expect(holidayOn(calendar.holidays, "2027-02-06").name).toBe("Trip");
    expect(holidayOn(calendar.holidays, "2027-02-09")).toBeNull();
  });
});
