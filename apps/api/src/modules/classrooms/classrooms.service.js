import pool from "../../db/pool.js";
import { inTransaction } from "../../db/transaction.js";

export async function getAll({ classIds = null } = {}) {
  if (classIds && !classIds.length) return [];
  const [rows] = await pool.query(
    `SELECT * FROM classrooms WHERE is_active = 1 ${classIds ? "AND id IN (?)" : ""}
     ORDER BY CAST(REGEXP_SUBSTR(grade, '[0-9]+') AS UNSIGNED), name, section, id`,
    classIds ? [classIds] : []
  );
  return rows;
}

export async function getById(id) {
  const [rows] = await pool.execute("SELECT * FROM classrooms WHERE id = ? AND is_active = 1", [id]);
  return rows[0] || null;
}

export async function create({ name, grade, section, academic_year }) {
  const [result] = await pool.execute(
    "INSERT INTO classrooms (name, grade, section, academic_year) VALUES (?, ?, ?, ?)",
    [name, grade, section || null, academic_year || null]
  );
  return await getById(result.insertId);
}

export async function update(id, data) {
  const fields = [];
  const values = [];
  for (const key of ["name", "grade", "section", "academic_year"]) {
    if (data[key] !== undefined) {
      fields.push(`${key} = ?`);
      values.push(data[key]);
    }
  }
  if (!fields.length) return getById(id);
  values.push(id);
  await pool.execute(`UPDATE classrooms SET ${fields.join(", ")} WHERE id = ?`, values);
  return getById(id);
}

/** Close a class. Its timetable goes with it, which frees its teachers in those periods. */
export async function remove(id) {
  await inTransaction(async (conn) => {
    await conn.execute("UPDATE classrooms SET is_active = 0 WHERE id = ?", [id]);
    await conn.execute("DELETE FROM timetable_lessons WHERE classroom_id = ?", [id]);
  });
}
