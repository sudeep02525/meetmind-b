import express from "express";
import momHistoryService from "../services/momHistoryService.js";
import { requireAuth } from "../middleware/auth.js";
import { sendPaginated } from "../utils/apiResponse.js";

const router = express.Router();

/**
 * GET /api/v1/moms/history
 * Every generated MOM the signed-in user is allowed to see.
 * Admin: all company projects. Manager / member: their projects only.
 *
 * Query: ?projectId= &status= &search= &page= &limit=
 */
router.get("/history", requireAuth, async (req, res, next) => {
  try {
    const { items, meta } = await momHistoryService.listMomHistory({
      user: req.user,
      query: req.query,
    });
    return sendPaginated(res, "MOM history fetched.", items, meta);
  } catch (error) {
    return next(error);
  }
});

export default router;
