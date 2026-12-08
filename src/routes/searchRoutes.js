const express = require("express");
const { requireAuth } = require("../middleware/auth");
const searchService = require("../services/searchService");
const { sendSuccess } = require("../utils/apiResponse");

const router = express.Router();

router.get("/", requireAuth, async (req, res) => {
  const data = await searchService.searchMemory({
    user: req.user,
    q: req.query.q,
    projectId: req.query.projectId,
  });
  return sendSuccess(res, 200, "Search results fetched.", data);
});

module.exports = router;
