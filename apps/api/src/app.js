// Builds the Express app. No side effects on import (no listen, no DB writes),
// so tests can import it directly. Startup lives in server.js.
import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import pinoHttp from "pino-http";
import logger from "./lib/logger.js";
import pool from "./db/pool.js";

import errorHandler from "./middleware/errorHandler.js";
import auth from "./middleware/auth.js";
import { byMethod, requirePermission } from "./middleware/access.js";

import authRoutes from "./modules/auth/auth.routes.js";
import dashboardRoutes from "./modules/dashboard/dashboard.routes.js";
import studentRoutes from "./modules/students/students.routes.js";
import teacherRoutes from "./modules/teachers/teachers.routes.js";
import classroomRoutes from "./modules/classrooms/classrooms.routes.js";
import enrollmentRoutes from "./modules/enrollments/enrollments.routes.js";
import curriculumRoutes from "./modules/curriculum/curriculum.routes.js";
import attendanceRoutes from "./modules/attendance/attendance.routes.js";
import feeRoutes from "./modules/fees/fees.routes.js";
import resultRoutes from "./modules/results/results.routes.js";
import examRoutes from "./modules/exams/exams.routes.js";
import aiRoutes from "./modules/ai/ai.routes.js";
import userRoutes from "./modules/users/users.routes.js";
import guardianRoutes from "./modules/guardians/guardians.routes.js";
import agentRoutes from "./agent/agent.routes.js";
import messageRoutes from "./modules/messages/messages.routes.js";
import webhookRoutes from "./modules/webhooks/webhooks.routes.js";
import onebillRoutes from "./modules/payments/onebill.routes.js";
import automationRoutes from "./modules/automations/automations.routes.js";
import settingsRoutes from "./modules/settings/settings.routes.js";
import admissionRoutes from "./modules/admissions/admissions.routes.js";
import calendarRoutes from "./modules/calendar/calendar.routes.js";
import timetableRoutes from "./modules/timetable/timetable.routes.js";
import whatsappBotRoutes from "./modules/whatsapp-bot/bot.routes.js";

const app = express();

// Allowed browser origins (comma-separated). In development the Vite proxy makes
// requests same-origin, so CORS only matters for other clients.
const corsOrigins = (process.env.CORS_ORIGINS || "http://localhost:5173,http://localhost:5174")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

// ---------- Global middleware ----------
app.disable("x-powered-by");
// Behind a reverse proxy, TRUST_PROXY (how many proxies, usually 1) makes req.ip the visitor's address
// instead of the proxy's, which the login limit and ONEBILL_ALLOWED_IPS depend on.
if (process.env.TRUST_PROXY) app.set("trust proxy", Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY);
app.use(helmet());
app.use(cors({ origin: corsOrigins }));
app.use(
  pinoHttp({
    logger,
    autoLogging: { ignore: (req) => req.url === "/health" || req.url === "/ready" },
    customLogLevel: (_req, res, err) =>
      err || res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "info",
    customSuccessMessage: (req, res, ms) =>
      `${req.method} ${req.originalUrl || req.url} → ${res.statusCode} (${Math.round(ms)}ms)`,
    customErrorMessage: (req, res) => `${req.method} ${req.originalUrl || req.url} → ${res.statusCode}`,
    // Keep only what is useful; never log headers (tokens) or bodies.
    serializers: {
      req: (req) => ({ id: req.id, method: req.method, url: req.url }),
      res: (res) => ({ statusCode: res.statusCode }),
    },
  })
);
// Provider callbacks verify signatures over the raw body, so they come before the JSON parser.
app.use("/webhooks", webhookRoutes);
app.use(express.json({ limit: "1mb" }));

// ---------- Public routes ----------
app.get("/health", (_req, res) => res.json({ status: "ok" })); // the process is up
// Up and able to work: the database answers. For load balancers and container health checks.
app.get("/ready", async (req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ status: "ready" });
  } catch (err) {
    req.log?.error({ err }, "Not ready: the database does not answer");
    res.status(503).json({ status: "unavailable" });
  }
});
app.use("/auth", authRoutes);
// 1LINK calls these when a parent pays a challan by 1Bill; they check 1LINK's own credentials.
app.use("/billing/1bill", onebillRoutes);

// ---------- Protected routes (require JWT) ----------
app.use(auth);

// Each section checks its permission: GET needs "x:read", anything else "x:write".
// Teachers are further limited to their classes inside the modules.
app.use("/dashboard", requirePermission("dashboard:read"), dashboardRoutes);
app.use("/students", byMethod("students:read", "students:write"), studentRoutes);
app.use("/admissions", requirePermission("students:write"), admissionRoutes);
app.use("/enrollments", byMethod("students:read", "students:write"), enrollmentRoutes);
app.use("/guardians", byMethod("students:read", "students:write"), guardianRoutes);
app.use("/teachers", byMethod("teachers:read", "teachers:write"), teacherRoutes);
app.use("/classrooms", byMethod("classes:read", "classes:write"), classroomRoutes);
app.use("/curriculum", byMethod("classes:read", "classes:write"), curriculumRoutes);
app.use("/calendar", byMethod("dashboard:read", "classes:write"), calendarRoutes);
app.use("/timetable", byMethod("classes:read", "classes:write"), timetableRoutes);
app.use("/attendance", byMethod("attendance:read", "attendance:write"), attendanceRoutes);
app.use("/fees", byMethod("fees:read", "fees:write"), feeRoutes);
app.use("/results", byMethod("results:read", "results:write"), resultRoutes);
app.use("/exams", byMethod("exams:read", "exams:write"), examRoutes);
app.use("/ai/exams", byMethod("exams:read", "exams:write"), examRoutes); // backward compatibility
app.use("/ai", requirePermission("reports:read"), aiRoutes);
app.use("/users", requirePermission("users:manage"), userRoutes);
app.use("/settings", requirePermission("users:manage"), settingsRoutes);
app.use("/assistant", requirePermission("assistant:use"), agentRoutes);
app.use("/messages", requirePermission("messages:read"), messageRoutes);
app.use("/automations", requirePermission("messages:draft"), automationRoutes);
app.use("/account/whatsapp", requirePermission("assistant:use"), whatsappBotRoutes); // your own number

// ---------- Error handler ----------
app.use(errorHandler);

export default app;
