import { Router } from "express";
import { requireRole } from "../middleware/security.js";
import { adminStats } from "../services/stats.js";

export function adminRoutes() {
  const router = Router();
  router.use(requireRole("admin"));

  router.get("/stats", (_req, res, next) => {
    adminStats().then((data) => res.json({ ok: true, data })).catch(next);
  });

  return router;
}
