import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import cookieParser from "cookie-parser";
import express from "express";
import helmet from "helmet";
import mongoose from "mongoose";
import { errorHandler, notFoundHandler } from "./middleware/errors.js";
import { loadUser, originCheck, requireCsrf, requireJson } from "./middleware/security.js";
import { adminRoutes } from "./routes/admin.js";
import { authRoutes } from "./routes/auth.js";
import { groupRoutes } from "./routes/groups.js";
import { meRoutes } from "./routes/me.js";

const here = path.dirname(fileURLToPath(import.meta.url));

export function createApp(config) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", config.nodeEnv === "production" ? 1 : false);

  const production = config.nodeEnv === "production";
  app.use(
    helmet({
      strictTransportSecurity: production,   // only meaningful over HTTPS
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'none'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'"],
          imgSrc: ["'self'", "data:"],
          connectSrc: ["'self'"],
          baseUri: ["'none'"],
          formAction: ["'self'"],
          frameAncestors: ["'none'"],
          upgradeInsecureRequests: production ? [] : null,
        },
      },
    }),
  );

  // Everything under /api: JSON only, small bodies, origin check, then who is calling, then CSRF.
  const api = express.Router();
  api.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  api.use(originCheck(config));
  api.use(requireJson);
  api.use(express.json({ limit: "10kb" }));
  api.use(cookieParser());
  api.use(loadUser(config));
  api.use(requireCsrf);

  api.get("/health", (_req, res) => {
    const connected = mongoose.connection.readyState === 1;
    res.status(connected ? 200 : 503).json({ ok: connected, data: { database: connected ? "connected" : "unavailable" } });
  });
  api.use("/auth", authRoutes(config));
  api.use("/groups", groupRoutes());
  api.use("/me", meRoutes());
  api.use("/admin", adminRoutes());
  api.use(notFoundHandler);
  api.use(errorHandler);
  app.use("/api", api);

  // In production the built React app is served from here too, so one process runs everything.
  const dist = path.resolve(here, "../../client/dist");
  if (fs.existsSync(path.join(dist, "index.html"))) {
    app.use(express.static(dist, { index: false, maxAge: "1h" }));
    app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
  }
  return app;
}
