import { Router } from "express";
import { requireAuth } from "../middleware/security.js";
import { mySchedule, scheduleCalendar } from "../services/schedule.js";

export function meRoutes() {
  const router = Router();
  router.use(requireAuth);

  router.get("/schedule", (req, res, next) => {
    mySchedule(req.user).then((data) => res.json({ ok: true, data })).catch(next);
  });

  router.get("/schedule.ics", (req, res, next) => {
    scheduleCalendar(req.user)
      .then((calendar) => {
        res.set("Content-Type", "text/calendar; charset=utf-8");
        res.set("Content-Disposition", 'attachment; filename="my-study-groups.ics"');
        res.send(calendar);
      })
      .catch(next);
  });

  return router;
}
