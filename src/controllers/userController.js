import userService from "../services/userService.js";
import authService from "../services/authService.js";
import { sendSuccess, sendPaginated } from "../utils/apiResponse.js";

async function listUsers(req, res) {
  const { items, meta } = await userService.listUsers({
    companyId: req.user.companyId,
    query: req.query,
  });
  return sendPaginated(res, "Users fetched.", items, meta);
}

async function inviteUser(req, res) {
  const data = await userService.inviteUser({
    company: req.company,
    inviter: req.user,
    ...req.body,
  });
  return sendSuccess(res, 201, "Employee invited.", data);
}

async function resendInvite(req, res) {
  const data = await userService.resendInvite({
    company: req.company,
    inviter: req.user,
    userId: req.params.userId,
  });
  return sendSuccess(res, 200, "Invite link regenerated.", data);
}

async function acceptInvite(req, res) {
  const { tokens, ...session } = await userService.acceptInvite({
    ...req.body,
    userAgent: req.headers["user-agent"],
  });
  authService.setAuthCookies(res, tokens.accessToken, tokens.refreshToken);
  return sendSuccess(res, 200, "Invitation accepted.", session);
}

async function updateUser(req, res) {
  const data = await userService.updateUser({
    companyId: req.user.companyId,
    actorId: req.user._id,
    userId: req.params.userId,
    updates: req.body,
  });
  return sendSuccess(res, 200, "User updated.", data);
}

async function deactivateUser(req, res) {
  const data = await userService.deactivateUser({
    companyId: req.user.companyId,
    actorId: req.user._id,
    userId: req.params.userId,
  });
  return sendSuccess(res, 200, "User deactivated.", data);
}

async function getMe(req, res) {
  return sendSuccess(res, 200, "Profile fetched.", {
    user: authService.sanitizeUser(req.user),
  });
}

async function updateMe(req, res) {
  const data = await userService.updateMe({
    userId: req.user._id,
    ...req.body,
  });
  return sendSuccess(res, 200, "Profile updated.", data);
}

export {
  listUsers,
  inviteUser,
  resendInvite,
  acceptInvite,
  updateUser,
  deactivateUser,
  getMe,
  updateMe,
};
export default {
  listUsers,
  inviteUser,
  resendInvite,
  acceptInvite,
  updateUser,
  deactivateUser,
  getMe,
  updateMe,
};
