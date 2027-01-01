import mysql from "mysql2/promise";
import { dbConfig } from "./config.js";

const pool = mysql.createPool({
  ...dbConfig(),
  database: process.env.DB_NAME || "school_management",
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  timezone: "+00:00",
});

export default pool;
