/**
 * The school's details (name, address, phone, bank account for challans, late fee fine, the language
 * parents get messages in, how parents can pay online: the 1Bill biller prefix and the Raast ID, and
 * the days the school is open). The principal edits them on the Settings and Calendar pages; anything
 * left empty falls back to the server settings.
 * Kept in memory so messages and prompts can read them without a query; refreshed on change.
 */
import pool from "../../db/pool.js";
import logger from "../../lib/logger.js";

let saved = {};

const fromEnv = () => ({
  name: process.env.SCHOOL_NAME || "",
  address: process.env.SCHOOL_ADDRESS || "",
  phone: process.env.SCHOOL_PHONE || "",
  bank_details: process.env.SCHOOL_BANK_DETAILS || "",
  late_fine: Number(process.env.FEE_LATE_FINE) || 0,
  sibling_discount: Number(process.env.SIBLING_DISCOUNT) || 0,
  message_language: process.env.MESSAGE_LANGUAGE === "ur" ? "ur" : "en",
  onebill_prefix: process.env.ONEBILL_PREFIX || "",
  raast_id: process.env.RAAST_ID || "",
  school_days: process.env.SCHOOL_DAYS || "1,2,3,4,5",
});

/** "1,2,3" → [1, 2, 3]: weekdays the school is open, 0 = Sunday … 6 = Saturday. */
const parseDays = (text) => [
  ...new Set(
    String(text)
      .split(",")
      .filter((d) => d.trim() !== "")
      .map(Number)
      .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
  ),
];

/** Current details: saved values first, server settings for anything not set. */
export function school() {
  const env = fromEnv();
  const pick = (key) => (saved[key] === null || saved[key] === undefined || saved[key] === "" ? env[key] : saved[key]);
  return {
    name: pick("name"),
    address: pick("address"),
    phone: pick("phone"),
    bank_details: pick("bank_details"),
    late_fine: Number(pick("late_fine")) || 0,
    sibling_discount: Number(pick("sibling_discount")) || 0,
    message_language: pick("message_language"), // parents without their own choice get messages in this
    onebill_prefix: pick("onebill_prefix"), // from 1LINK when the school registers as a 1Bill biller
    raast_id: pick("raast_id"), // the school account's IBAN or Raast alias
    school_days: parseDays(pick("school_days")), // set on the Calendar page
    currency: process.env.CURRENCY || "USD",
    timezone: process.env.SCHOOL_TIMEZONE || "Asia/Karachi",
  };
}

/** Reload the saved details from the database (at start-up and after a change). */
export async function refreshSchool() {
  try {
    const [[row]] = await pool.query(
      `SELECT name, address, phone, bank_details, late_fine, sibling_discount, message_language,
              onebill_prefix, raast_id, school_days FROM school_settings WHERE id = 1`
    );
    saved = row ?? {};
  } catch (err) {
    logger.warn({ err: err.message }, "Could not load school settings; using server settings");
  }
  return school();
}

/** Save what the principal entered (empty text clears a value back to the server setting). */
export async function updateSchool(changes, userId) {
  const fields = [
    "name",
    "address",
    "phone",
    "bank_details",
    "late_fine",
    "sibling_discount",
    "message_language",
    "onebill_prefix",
    "raast_id",
    "school_days",
  ].filter((k) => changes[k] !== undefined);
  if (fields.length) {
    const value = (k) =>
      ["late_fine", "sibling_discount"].includes(k) ? Number(changes[k]) || 0 : String(changes[k]).trim() || null;
    await pool.query(
      `INSERT INTO school_settings (id, ${fields.join(", ")}, updated_by) VALUES (1, ${fields.map(() => "?").join(", ")}, ?)
       ON DUPLICATE KEY UPDATE ${fields.map((k) => `${k} = VALUES(${k})`).join(", ")}, updated_by = VALUES(updated_by)`,
      [...fields.map(value), userId]
    );
  }
  return refreshSchool();
}
