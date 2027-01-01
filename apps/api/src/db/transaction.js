import pool from "./pool.js";

const ATTEMPTS = 4;
const isDeadlock = (err) => err.code === "ER_LOCK_DEADLOCK";
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Run `work(conn)` in one transaction: committed if it returns, rolled back if it throws.
 *
 * When two people save the same thing at the same moment, MySQL may cancel one of them (a deadlock) and
 * expects it to be tried again, so `work` can run more than once: keep anything it counts or collects
 * inside it, and do nothing in it that a rollback can't undo (such as sending a message).
 */
export async function inTransaction(work) {
  for (let attempt = 1; ; attempt++) {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const result = await work(conn);
      await conn.commit();
      return result;
    } catch (err) {
      await conn.rollback();
      if (!isDeadlock(err) || attempt === ATTEMPTS) throw err;
    } finally {
      conn.release();
    }
    await pause(Math.random() * 20 * attempt);
  }
}
