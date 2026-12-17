import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { env } from "../config/env.js";
import { User, Company, ProjectMember } from "../models/index.js";
import { USER_ROLES, USER_STATUSES, NOTIFICATION_TYPES } from "../constants/enums.js";
import { ApiError } from "../utils/ApiError.js";
import { sha256, generateOpaqueToken, escapeRegex } from "../utils/crypto.js";
import { buildPagination, buildMeta } from "../utils/apiResponse.js";
import authService from "./authService.js";
import notificationService from "./notificationService.js";

async function listUsers({ companyId, query }) {
  const { page, limit, skip } = buildPagination(query);
  const filter = { companyId };

  if (query.status && Object.values(USER_STATUSES).includes(query.status)) {
    filter.status = query.status;
  }

  if (query.search && query.search.trim()) {
    const rx = new RegExp(escapeRegex(query.search.trim()), "i");
    filter.$or = [{ name: rx }, { email: rx }];
  }

  const [users, total] = await Promise.all([
    User.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    User.countDocuments(filter),
  ]);

  const userIds = users.map((u) => u._id);
  const countsAgg = await ProjectMember.aggregate([
    { $match: { userId: { $in: userIds } } },
    { $group: { _id: "$userId", count: { $sum: 1 } } },
  ]);
  const countMap = new Map(countsAgg.map((c) => [String(c._id), c.count]));

  const items = users.map((u) => ({
    ...authService.sanitizeUser(u),
    projectCount: countMap.get(String(u._id)) || 0,
    projectsCount: countMap.get(String(u._id)) || 0,
    createdAt: u.createdAt,
  }));

  return {
    items,
    meta: buildMeta(page, limit, total),
  };
}

const INVITE_TTL_MS = 72 * 60 * 60 * 1000;

function buildInviteLink({ company, inviter, user, rawToken }) {
  const params = new URLSearchParams({
    company: company.name,
    inviter: inviter.name,
    name: user.name,
  });
  return `${env.frontendUrl}/invite/${rawToken}?${params.toString()}`;
}

async function inviteUser({ company, inviter, name, email, role }) {
  const targetRole = role || USER_ROLES.MEMBER;
  if (inviter.role === USER_ROLES.PROJECT_MANAGER && targetRole !== USER_ROLES.MEMBER) {
    throw ApiError.forbidden("Project managers can only invite members.");
  }

  const existing = await User.findOne({ email: email.toLowerCase() }).lean();
  if (existing) {
    throw ApiError.duplicate("A user with this email already exists.", [
      { field: "email", message: "Email is already registered or invited." },
    ]);
  }

  const rawToken = generateOpaqueToken(24);
  const inviteExpiresAt = new Date(Date.now() + INVITE_TTL_MS);

  const user = await User.create({
    companyId: company._id,
    name,
    email: email.toLowerCase(),
    role: role || USER_ROLES.MEMBER,
    status: USER_STATUSES.INVITED,
    inviteToken: sha256(rawToken),
    inviteExpiresAt,
    invitedBy: inviter._id,
  });

  const inviteLink = buildInviteLink({ company, inviter, user, rawToken });

  if (!env.isProd) {
    console.log(`[Invite] ${user.email} -> ${inviteLink}`);
  }

  return {
    user: authService.sanitizeUser(user),
    inviteLink,
    link: inviteLink,
  };
}

async function resendInvite({ company, inviter, userId }) {
  const user = await User.findOne({ _id: userId, companyId: company._id });
  if (!user) {
    throw ApiError.notFound("Employee not found.");
  }

  if (user.status !== USER_STATUSES.INVITED) {
    throw ApiError.badRequest("Only pending invitations can be resent.");
  }

  const rawToken = generateOpaqueToken(24);
  user.inviteToken = sha256(rawToken);
  user.inviteExpiresAt = new Date(Date.now() + INVITE_TTL_MS);
  user.invitedBy = inviter._id;
  await user.save();

  const inviteLink = buildInviteLink({ company, inviter, user, rawToken });

  if (!env.isProd) {
    console.log(`[Invite resend] ${user.email} -> ${inviteLink}`);
  }

  return {
    user: authService.sanitizeUser(user),
    inviteLink,
    link: inviteLink,
  };
}

async function acceptInvite({ token, name, password, userAgent }) {
  const tokenHash = sha256(token);
  const user = await User.findOne({ inviteToken: tokenHash }).select(
    "+inviteToken +passwordHash"
  );

  if (!user) {
    throw ApiError.notFound("Invite link is invalid or has already been used.");
  }

  if (!user.inviteExpiresAt || user.inviteExpiresAt <= new Date()) {
    throw ApiError.tokenExpired("Invite link has expired. Ask your admin for a new invite.");
  }

  const company = await Company.findById(user.companyId);
  if (!company || !company.isActive) {
    throw ApiError.notFound("Company workspace not found.");
  }

  if (name) {
    user.name = name;
  }
  user.passwordHash = await bcrypt.hash(password, 10);
  user.status = USER_STATUSES.ACTIVE;
  user.inviteToken = undefined;
  user.inviteExpiresAt = null;
  user.lastLoginAt = new Date();
  await user.save();

  if (user.invitedBy) {
    await notificationService.createNotification({
      companyId: company._id,
      userId: user.invitedBy,
      type: NOTIFICATION_TYPES.INVITE_ACCEPTED,
      title: `${user.name} joined ${company.name}`,
      body: `${user.email} accepted their invitation.`,
      link: "/team",
    });
  }

  const tokens = await authService.createSessionTokens(user, userAgent);
  const session = await authService.buildSessionPayload(user, company);
  return { ...session, tokens };
}

async function updateUser({ companyId, actorId, userId, updates }) {
  if (!mongoose.Types.ObjectId.isValid(userId)) {
    throw ApiError.notFound("User not found.");
  }

  const user = await User.findOne({ _id: userId, companyId });
  if (!user) {
    throw ApiError.notFound("User not found.");
  }

  if (String(user._id) === String(actorId)) {
    if (updates.status === USER_STATUSES.INACTIVE) {
      throw ApiError.invalidState("You cannot deactivate your own account.");
    }
    if (updates.role && updates.role !== USER_ROLES.COMPANY_ADMIN) {
      const otherAdmins = await User.countDocuments({
        companyId,
        _id: { $ne: user._id },
        role: USER_ROLES.COMPANY_ADMIN,
        status: USER_STATUSES.ACTIVE,
      });
      if (otherAdmins === 0) {
        throw ApiError.invalidState("Company must have at least one active admin.");
      }
    }
  }

  if (updates.role !== undefined) user.role = updates.role;
  if (updates.status !== undefined) user.status = updates.status;

  await user.save();
  return { user: authService.sanitizeUser(user) };
}

async function deactivateUser({ companyId, actorId, userId }) {
  if (!mongoose.Types.ObjectId.isValid(userId)) {
    throw ApiError.notFound("User not found.");
  }
  if (String(userId) === String(actorId)) {
    throw ApiError.invalidState("You cannot deactivate your own account.");
  }

  const user = await User.findOne({ _id: userId, companyId });
  if (!user) {
    throw ApiError.notFound("User not found.");
  }

  user.status = USER_STATUSES.INACTIVE;
  await user.save();

  return { user: authService.sanitizeUser(user) };
}

async function updateMe({ userId, name, avatarUrl, currentPassword, newPassword }) {
  const user = await User.findById(userId).select("+passwordHash");
  if (!user) {
    throw ApiError.notFound("User not found.");
  }

  if (name !== undefined) user.name = name;
  if (avatarUrl !== undefined) user.avatarUrl = avatarUrl;

  if (newPassword) {
    if (!currentPassword) {
      throw ApiError.validation("Current password is required to set a new password.", [
        { field: "currentPassword", message: "Current password is required" },
      ]);
    }
    const ok = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!ok) {
      throw ApiError.validation("Current password is incorrect.", [
        { field: "currentPassword", message: "Incorrect password" },
      ]);
    }
    user.passwordHash = await bcrypt.hash(newPassword, 10);
  }

  await user.save();
  return { user: authService.sanitizeUser(user) };
}

export {
  listUsers,
  inviteUser,
  resendInvite,
  acceptInvite,
  updateUser,
  deactivateUser,
  updateMe,
};
export default {
  listUsers,
  inviteUser,
  resendInvite,
  acceptInvite,
  updateUser,
  deactivateUser,
  updateMe,
};
