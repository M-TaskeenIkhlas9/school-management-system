import { describe, expect, it } from "vitest";
import { ACTIVITY_KINDS, describeActivity } from "./labels.js";

const line = (action, details = {}, rest = {}) => describeActivity({ action, details, ...rest });

describe("describeActivity", () => {
  it("says what kind of thing was prepared or approved", () => {
    expect(line("action.propose", { type: "mark_attendance" })).toBe("Prepared a class register for approval");
    expect(line("action.approve", { type: "record_fee_payment" })).toBe("Approved a fee payment");
    expect(line("action.approve", { type: "send_parent_messages" })).toBe("Approved a message to parents");
  });

  it("describes money, admissions, attendance and calendar changes in words", () => {
    expect(line("fees.generate", { month: "2027-01", created: 12 })).toBe("Created 12 fees for 2027-01");
    expect(line("attendance.register", { present: 20, late: 1, absent: 2, leave: 1 })).toBe(
      "Marked a register: 20 present, 1 late, 2 absent, 1 on leave"
    );
    expect(line("admissions.leave", { slc_number: 4 })).toBe("Issued School Leaving Certificate no. 4");
    expect(line("calendar.holiday.add", { name: "Eid", starts_on: "2027-03-10", ends_on: "2027-03-12" })).toBe(
      "Added the holiday Eid (10 Mar 2027 to 12 Mar 2027)"
    );
    expect(line("calendar.school_days", { school_days: [1, 2, 3, 4, 5, 6] })).toBe(
      "Set the school days: Mon, Tue, Wed, Thu, Fri, Sat"
    );
    expect(line("timetable.cover", { day: "2027-01-04", teacher: "Sara Ahmed", class: "Class 5" })).toBe(
      "Gave Sara Ahmed a cover lesson in Class 5 on 4 Jan 2027"
    );
  });

  it("offers a filter for every area", () => {
    const prefixes = ACTIVITY_KINDS.map(([key]) => key);
    for (const key of ["fees.", "admissions.", "attendance.", "calendar.", "timetable."]) {
      expect(prefixes).toContain(key);
    }
  });
});
