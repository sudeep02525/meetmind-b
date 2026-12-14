import express from "express";
import { requireAuth } from "../middleware/auth.js";
import searchService from "../services/searchService.js";
import { sendSuccess } from "../utils/apiResponse.js";

const router = express.Router();

router.get("/", requireAuth, async (req, res) => {
  const data = await searchService.searchMemory({
    user: req.user,
    q: req.query.q,
    projectId: req.query.projectId,
  });
  return sendSuccess(res, 200, "Search results fetched.", data);
});

export default router;
