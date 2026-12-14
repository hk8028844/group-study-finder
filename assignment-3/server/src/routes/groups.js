import { Router } from "express";
import { validateFilters } from "../lib/validate.js";
import { requireAuth } from "../middleware/security.js";
import * as groups from "../services/groups.js";

export function groupRoutes() {
  const router = Router();
  const wrap = (handler) => (req, res, next) => Promise.resolve(handler(req, res)).catch(next);

  // Public: guests can browse. Logged-in users also get their own join state on every card.
  router.get("/", wrap(async (req, res) => {
    const data = await groups.searchGroups(req.user, validateFilters(req.query));
    res.json({ ok: true, data });
  }));

  router.get("/:id", wrap(async (req, res) => {
    res.json({ ok: true, data: { group: await groups.getGroup(req.user, req.params.id) } });
  }));

  router.post("/", requireAuth, wrap(async (req, res) => {
    const group = await groups.createGroup(req.user, req.body);
    res.status(201).location(`/api/groups/${group.id}`).json({ ok: true, data: { group } });
  }));

  router.put("/:id", requireAuth, wrap(async (req, res) => {
    res.json({ ok: true, data: { group: await groups.updateGroup(req.user, req.params.id, req.body) } });
  }));

  router.delete("/:id", requireAuth, wrap(async (req, res) => {
    await groups.deleteGroup(req.user, req.params.id);
    res.json({ ok: true, data: { deleted: true } });
  }));

  // Membership of the current user in one group.
  router.post("/:id/members", requireAuth, wrap(async (req, res) => {
    res.status(201).json({ ok: true, data: { group: await groups.joinGroup(req.user, req.params.id) } });
  }));

  router.delete("/:id/members/me", requireAuth, wrap(async (req, res) => {
    res.json({ ok: true, data: { group: await groups.leaveGroup(req.user, req.params.id) } });
  }));

  return router;
}
