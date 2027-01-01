// One server for the web app and the API (production), readiness, and password recovery. *_test database only.
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test-secret-that-is-long-enough-for-config-check";
process.env.DB_NAME = process.env.DB_NAME || "school_management_test";

if (!process.env.DB_NAME.endsWith("_test")) {
  throw new Error(`Refusing to run destructive tests against "${process.env.DB_NAME}" — DB_NAME must end with _test`);
}

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const EMAIL = "locked.out@production.test";
let request; // the whole system
let pool;
let dist;
let createUser;
let resetPassword;
let webDist;

beforeAll(async () => {
  dist = fs.mkdtempSync(path.join(os.tmpdir(), "edumanage-web-"));
  fs.mkdirSync(path.join(dist, "assets"));
  fs.writeFileSync(path.join(dist, "index.html"), "<!doctype html><title>EduManage</title>");
  fs.writeFileSync(path.join(dist, "assets/index-abc123.js"), `console.log("app");${" ".repeat(2000)}`);

  const supertest = (await import("supertest")).default;
  const api = (await import("../src/app.js")).default;
  const web = await import("../src/web.js");
  webDist = web.webDist;
  pool = (await import("../src/db/pool.js")).default;
  ({ createUser } = await import("../src/modules/auth/auth.service.js"));
  ({ resetPassword } = await import("../src/cli/reset-password.js"));
  request = supertest(web.withWebApp(api, dist));
  await pool.execute("DELETE FROM users WHERE email = ?", [EMAIL]);
});

afterAll(async () => {
  await pool.execute("DELETE FROM users WHERE email = ?", [EMAIL]);
  await pool.end();
  fs.rmSync(dist, { recursive: true });
});

describe("One server for everything", () => {
  it("serves the web app on every page address", async () => {
    for (const page of ["/", "/timetable", "/students?id=3"]) {
      const res = await request.get(page);
      expect(res.status).toBe(200);
      expect(res.text).toContain("<title>EduManage</title>");
      expect(res.headers["cache-control"]).toBe("no-cache"); // a new version shows at once
    }
  });

  it("answers the API under /api, and never with the web page", async () => {
    const res = await request.get("/api/students");
    expect(res.status).toBe(401);
    expect(res.body.code).toBe("AUTH_REQUIRED");
  });

  it("keeps the addresses that banks, WhatsApp and monitoring call", async () => {
    expect((await request.get("/health")).body).toEqual({ status: "ok" });
    expect((await request.get("/ready")).body).toEqual({ status: "ready" });
    for (const url of ["/webhooks/whatsapp", "/billing/1bill/BillInquiry"]) {
      const res = await request.post(url).send({});
      expect(res.headers["content-type"]).toMatch(/json/);
      expect(res.text).not.toContain("<title>");
    }
  });

  it("lets browsers keep built files for good, compressed, and reports missing files as missing", async () => {
    const res = await request.get("/assets/index-abc123.js").set("Accept-Encoding", "gzip");
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toContain("immutable");
    expect(res.headers["content-encoding"]).toBe("gzip");
    expect((await request.get("/assets/old.js")).status).toBe(404);
    expect((await request.get("/../package.json")).status).toBe(404);
  });

  it("allows only its own scripts", async () => {
    const policy = (await request.get("/")).headers["content-security-policy"];
    expect(policy).toContain("script-src 'self'");
    expect(policy).not.toContain("upgrade-insecure-requests"); // would break a school network without https
  });

  it("serves only the API when there is no built web app", () => {
    const before = process.env.WEB_DIST;
    process.env.WEB_DIST = path.join(dist, "nowhere");
    expect(webDist()).toBeNull();
    process.env.WEB_DIST = dist;
    expect(webDist()).toBe(dist);
    if (before === undefined) delete process.env.WEB_DIST;
    else process.env.WEB_DIST = before;
  });
});

describe("Reaching the database", () => {
  it("accepts the server's key only on this computer or a network we trust", async () => {
    const { dbConfig } = await import("../src/db/config.js");
    expect(dbConfig({}).allowPublicKeyRetrieval).toBe(true); // localhost
    expect(dbConfig({ DB_HOST: "db.example.pk" }).allowPublicKeyRetrieval).toBe(false);
    expect(dbConfig({ DB_HOST: "mysql", DB_TRUST_NETWORK: "true" }).allowPublicKeyRetrieval).toBe(true);
  });

  it("checks who it is talking to when TLS is on", async () => {
    const { dbConfig } = await import("../src/db/config.js");
    const config = dbConfig({ DB_HOST: "db.example.pk", DB_SSL: "true" });
    expect(config.ssl).toEqual({ verifyIdentity: true });
    expect(config.allowPublicKeyRetrieval).toBeUndefined();
  });
});

describe("Getting back in after a forgotten password", () => {
  const login = (password) => request.post("/api/auth/login").send({ email: EMAIL, password });

  it("gives a new temporary password and ends the old sessions", async () => {
    await createUser({ username: "Locked Out", email: EMAIL, password: "old-password-1", role: "admin" });
    const { token } = (await login("old-password-1")).body;

    const { password } = await resetPassword(` ${EMAIL.toUpperCase()} `);
    expect(password).toMatch(/^[A-HJ-NP-Za-km-z2-9]{12}$/);

    expect((await login("old-password-1")).status).toBe(401);
    expect((await request.get("/api/auth/me").set("Authorization", `Bearer ${token}`)).status).toBe(401);
    expect((await login(password)).status).toBe(200);
    const [[log]] = await pool.query(
      "SELECT details FROM audit_log WHERE action = 'user.password_reset_cli' ORDER BY id DESC LIMIT 1"
    );
    expect(JSON.stringify(log)).not.toContain(password);
  });

  it("says so when the email is unknown", async () => {
    await expect(resetPassword("nobody@production.test")).rejects.toThrow("No account with the email");
  });
});
