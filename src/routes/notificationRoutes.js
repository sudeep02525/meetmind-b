const express = require("express");
const notificationController = require("../controllers/notificationController");
const { requireAuth } = require("../middleware/auth");

const router = express.Router();

router.get("/", requireAuth, notificationController.listNotifications);
router.get("/unread-count", requireAuth, notificationController.getUnreadCount);
router.patch("/read-all", requireAuth, notificationController.markAllRead);
router.patch("/:notificationId/read", requireAuth, notificationController.markRead);

module.exports = router;
