import { Notification } from "../models/index.js";
import { buildPagination, buildMeta } from "../utils/apiResponse.js";
import { ApiError } from "../utils/ApiError.js";

async function createNotification({ companyId, userId, type, title, body = "", link = "" }) {
  if (!companyId || !userId) return null;
  return Notification.create({
    companyId,
    userId,
    type,
    title: String(title || "").slice(0, 120),
    body: String(body || "").slice(0, 240),
    link,
  });
}

async function listNotifications({ companyId, userId, query }) {
  const { page, limit, skip } = buildPagination(query);
  const filter = { companyId, userId };
  if (query.unread === "true") {
    filter.readAt = null;
  }

  const [items, total] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Notification.countDocuments(filter),
  ]);

  return {
    items: items.map((n) => ({
      ...n,
      _id: String(n._id),
      companyId: String(n.companyId),
      userId: String(n.userId),
    })),
    meta: buildMeta(page, limit, total),
  };
}

async function getUnreadCount({ companyId, userId }) {
  const count = await Notification.countDocuments({
    companyId,
    userId,
    readAt: null,
  });
  return { count, unreadCount: count };
}

async function markAsRead({ companyId, userId, notificationId }) {
  const updated = await Notification.findOneAndUpdate(
    { _id: notificationId, companyId, userId },
    { $set: { readAt: new Date() } },
    { returnDocument: "after" }
  ).lean();

  if (!updated) {
    throw ApiError.notFound("Notification not found.");
  }

  return { ...updated, _id: String(updated._id) };
}

async function markAllAsRead({ companyId, userId }) {
  const result = await Notification.updateMany(
    { companyId, userId, readAt: null },
    { $set: { readAt: new Date() } }
  );
  return { updatedCount: result.modifiedCount || 0 };
}

export {
  createNotification,
  listNotifications,
  getUnreadCount,
  markAsRead,
  markAllAsRead,
};
export default {
  createNotification,
  listNotifications,
  getUnreadCount,
  markAsRead,
  markAllAsRead,
};
