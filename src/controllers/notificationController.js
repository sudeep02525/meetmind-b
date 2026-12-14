import notificationService from "../services/notificationService.js";
import { sendSuccess, sendPaginated } from "../utils/apiResponse.js";

async function listNotifications(req, res) {
  const { items, meta } = await notificationService.listNotifications({
    companyId: req.user.companyId,
    userId: req.user._id,
    query: req.query,
  });
  return sendPaginated(res, "Notifications fetched.", items, meta);
}

async function getUnreadCount(req, res) {
  const data = await notificationService.getUnreadCount({
    companyId: req.user.companyId,
    userId: req.user._id,
  });
  return sendSuccess(res, 200, "Unread notification count fetched.", data);
}

async function markRead(req, res) {
  const notification = await notificationService.markAsRead({
    companyId: req.user.companyId,
    userId: req.user._id,
    notificationId: req.params.notificationId,
  });
  return sendSuccess(res, 200, "Notification marked as read.", { notification });
}

async function markAllRead(req, res) {
  const data = await notificationService.markAllAsRead({
    companyId: req.user.companyId,
    userId: req.user._id,
  });
  return sendSuccess(res, 200, "All notifications marked as read.", data);
}

export {
  listNotifications,
  getUnreadCount,
  markRead,
  markAllRead,
};
export default {
  listNotifications,
  getUnreadCount,
  markRead,
  markAllRead,
};
