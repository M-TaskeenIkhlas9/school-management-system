/**
 * Production: one server for the whole app. The API is under /api (as the web app calls it), provider
 * callbacks and health checks keep their own paths, and everything else is the built web app.
 * In development Vite serves the web app instead and proxies /api here.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import compression from "compression";
import express from "express";
import helmet from "helmet";

const DEFAULT_DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../web/dist");

/** The built web app's folder: WEB_DIST, or apps/web/dist in production. null = serve only the API. */
export function webDist() {
  const dir = process.env.WEB_DIST || (process.env.NODE_ENV === "production" ? DEFAULT_DIST : "");
  return dir && fs.existsSync(path.join(dir, "index.html")) ? path.resolve(dir) : null;
}

// Called by 1LINK, Twilio, Meta, the bank and monitoring, without the /api prefix.
const DIRECT = /^\/(webhooks|billing\/1bill|health|ready)(\/|$)/;

export function withWebApp(api, dist) {
  const root = express();
  root.disable("x-powered-by");
  root.set("trust proxy", api.get("trust proxy"));
  root.use((req, res, next) => (DIRECT.test(req.path) ? api(req, res, next) : next()));
  root.use("/api", api);

  // Only the web app is compressed: the assistant's answers are streamed and must not be buffered.
  root.use(compression());
  root.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
          fontSrc: ["'self'", "https://fonts.gstatic.com"],
          imgSrc: ["'self'", "data:", "blob:"],
          connectSrc: ["'self'"],
          frameAncestors: ["'none'"],
          // A school may run this on its own network without https, where upgrading would break it.
          upgradeInsecureRequests: process.env.PUBLIC_BASE_URL?.startsWith("https:") ? [] : null,
        },
      },
    })
  );
  root.use(
    express.static(dist, {
      index: false,
      setHeaders(res, file) {
        // Built files have a hash in their name, so they never change; the rest is checked each time.
        const hashed = path.relative(dist, file).startsWith(`assets${path.sep}`);
        res.setHeader("Cache-Control", hashed ? "public, max-age=31536000, immutable" : "no-cache");
      },
    })
  );
  // Every page of the single-page app is index.html; a missing file stays a 404.
  root.use((req, res, next) => {
    if (!["GET", "HEAD"].includes(req.method) || path.extname(req.path)) return next();
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile("index.html", { root: dist });
  });
  root.use((_req, res) => res.status(404).json({ error: "Not found", code: "NOT_FOUND" }));
  return root;
}
