import express from "express";
import notificationController from "../controllers/notificationController.js";
import { requireAuth } from "../middleware/auth.js";

const router = express.Router();

router.get("/", requireAuth, notificationController.listNotifications);
router.get("/unread-count", requireAuth, notificationController.getUnreadCount);
router.patch("/read-all", requireAuth, notificationController.markAllRead);
router.patch("/:notificationId/read", requireAuth, notificationController.markRead);

export default router;
