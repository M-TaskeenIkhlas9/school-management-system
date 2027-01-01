/** Human words for roles, permissions and audit entries. */
import { displayDate, formatCurrency } from "../../lib/format.js";

export const ROLE_LABEL = { principal: "Principal", admin: "Admin", accountant: "Accountant", teacher: "Teacher" };

export const ROLE_SUMMARY = {
  principal: "Everything, including money, messages to parents and managing accounts.",
  admin: "Runs records and accounts (students, teachers, classes, users) but not money.",
  accountant: "Fees and payments; sees students and classes only to know who pays.",
  teacher: "Only their assigned classes: students, attendance, results and exams.",
};

const AREA = {
  dashboard: "Dashboard",
  students: "Students & guardians",
  teachers: "Teachers",
  classes: "Classes & curriculum",
  attendance: "Attendance",
  results: "Results",
  exams: "Exams",
  fees: "Fees & payments",
  reports: "Reports",
  users: "User accounts",
  assistant: "AI assistant",
  messages: "Messages to parents",
};
const VERB = { read: "view", write: "edit", manage: "manage", use: "use", draft: "draft", send: "approve & send" };

/** Group permissions by area: [{ area, verbs: ["view", "edit"] }]. */
export function describePermissions(permissions) {
  const byArea = new Map();
  for (const p of permissions) {
    const [area, verb] = p.split(":");
    const list = byArea.get(area) ?? [];
    list.push(VERB[verb] ?? verb);
    byArea.set(area, list);
  }
  return Object.keys(AREA)
    .filter((area) => byArea.has(area))
    .map((area) => ({ area: AREA[area], verbs: byArea.get(area) }));
}

export const ACTIVITY_KINDS = [
  ["", "Everything"],
  ["auth.", "Sign-ins & passwords"],
  ["user.", "Account changes"],
  ["teacher.", "Class assignments"],
  ["action.", "Approvals"],
  ["fees.", "Fees & payments"],
  ["attendance.", "Attendance"],
  ["admissions.", "Admissions & leaving"],
  ["calendar.", "School calendar"],
  ["timetable.", "Timetable"],
  ["automation.", "Automations"],
];

const ACTION_LABEL = {
  record_fee_payment: "a fee payment",
  mark_attendance: "a class register",
  send_parent_messages: "a message to parents",
};
const actionLabel = (type) => ACTION_LABEL[type] ?? "an action";
const count = (n, one, many = `${one}s`) => `${n ?? 0} ${n === 1 ? one : many}`;
const SHORT_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const holiday = (d) =>
  `${d.name} (${displayDate(d.starts_on)}${d.ends_on && d.ends_on !== d.starts_on ? ` to ${displayDate(d.ends_on)}` : ""})`;

/** One line describing an audit entry. */
export function describeActivity(a) {
  const d = a.details ?? {};
  const target = a.target_name ?? `account #${a.entity_id}`;
  switch (a.action) {
    case "auth.login":
      return "Signed in";
    case "auth.login_failed":
      return `Failed sign-in attempt for ${d.email ?? "an unknown email"}`;
    case "auth.password_change":
      return "Changed their own password";
    case "user.create":
      return `Created an account for ${target} (${ROLE_LABEL[d.role] ?? d.role})`;
    case "user.update": {
      const parts = [];
      if (d.role) parts.push(`role → ${ROLE_LABEL[d.role] ?? d.role}`);
      if (d.is_active === false) parts.push("deactivated");
      if (d.is_active === true) parts.push("reactivated");
      if (d.password_changed) parts.push("password reset");
      if (d.classroom_ids) parts.push(`classes → ${d.classroom_ids.length}`);
      if (d.username) parts.push(`name → ${d.username}`);
      return `Updated ${target}${parts.length ? `: ${parts.join(", ")}` : ""}`;
    }
    case "user.sign_out_everywhere":
      return `Signed ${target} out everywhere`;
    case "teacher.classes.set":
      return `Set classes of teacher #${a.entity_id} (${d.classroom_ids?.length ?? 0})`;
    case "action.propose":
      return `Prepared ${actionLabel(d.type)} for approval`;
    case "action.edit":
      return "Edited a prepared message";
    case "automation.create":
      return `Created an automation (${d.kind?.replace("_", " ") ?? "rule"}${d.mode === "auto" ? ", sends automatically" : ""})`;
    case "automation.update":
      return d.is_active === false
        ? "Paused an automation"
        : d.is_active === true
          ? "Turned on an automation"
          : "Changed an automation";
    case "automation.delete":
      return "Deleted an automation";
    case "automation.run":
      return `Ran an automation by hand (${d.status})`;
    case "action.approve":
      return `Approved ${actionLabel(d.type)}`;
    case "action.reject":
      return "Rejected a prepared action";
    case "user.password_reset_cli":
      return `Password of ${target} was reset on the server`;
    case "students.import":
      return `Imported ${count(d.added, "student")} from a file`;
    case "attendance.register":
      return `Marked a register: ${d.present ?? 0} present, ${d.late ?? 0} late, ${d.absent ?? 0} absent${d.leave ? `, ${d.leave} on leave` : ""}`;
    case "results.remarks":
      return `Saved ${count(d.saved, "report-card remark")} for ${d.term}`;
    case "settings.school":
      return "Changed the school's details";
    case "admissions.promote":
      return d.to ? "Promoted a class" : "Passed out a class";
    case "admissions.leave":
      return `Issued School Leaving Certificate no. ${d.slc_number}`;
    case "admissions.readmit":
      return "Admitted a former student again";
    case "fees.generate":
      return `Created ${count(d.created, "fee")} for ${d.month}`;
    case "fees.payment":
      return `Received a fee payment of ${formatCurrency(d.amount)}`;
    case "fees.family_payment":
      return `Received a family payment of ${formatCurrency(d.amount)} for ${count(d.fees, "fee")}`;
    case "fees.delete":
      return "Removed a fee record";
    case "fees.concession":
      return "Gave a student a fee concession";
    case "fees.concession_end":
      return "Ended a fee concession";
    case "fees.online_import":
      return "Imported online payments from a bank file";
    case "fees.online_match":
      return "Matched an online payment to a fee";
    case "fees.online_ignore":
      return "Set an online payment aside";
    case "calendar.school_days":
      return `Set the school days: ${(d.school_days ?? []).map((n) => SHORT_DAYS[n]).join(", ")}`;
    case "calendar.holiday.add":
      return `Added the holiday ${holiday(d)}`;
    case "calendar.holiday.update":
      return `Changed the holiday ${holiday(d)}`;
    case "calendar.holiday.remove":
      return `Removed the holiday ${holiday(d)}`;
    case "calendar.holiday.national":
      return `Added ${count(d.added, "national holiday")} for ${d.year}`;
    case "timetable.periods":
      return `Changed the periods of the school day (${d.periods})`;
    case "timetable.cover":
      return `Gave ${d.teacher} a cover lesson in ${d.class} on ${displayDate(d.day)}`;
    case "whatsapp.link_code":
      return "Asked for a code to use the assistant on WhatsApp";
    case "whatsapp.link":
      return "Connected WhatsApp to their account";
    case "whatsapp.unlink":
      return "Disconnected WhatsApp from their account";
    default:
      return a.action;
  }
}

/** A readable temporary password (no 0/O/1/l look-alikes). */
export function generatePassword(length = 12) {
  const chars = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint32Array(length));
  return Array.from(bytes, (n) => chars[n % chars.length]).join("");
}

/** "::ffff:127.0.0.1" → "127.0.0.1" */
export const displayIp = (ip) => (ip ? String(ip).replace(/^::ffff:/, "") : "—");
