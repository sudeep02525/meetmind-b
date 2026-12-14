import authService from "../services/authService.js";
import { sendSuccess } from "../utils/apiResponse.js";

async function registerCompany(req, res) {
  const { tokens, ...session } = await authService.registerCompany({
    ...req.body,
    userAgent: req.headers["user-agent"],
  });
  authService.setAuthCookies(res, tokens.accessToken, tokens.refreshToken);
  return sendSuccess(res, 201, "Company workspace created.", session);
}

async function login(req, res) {
  const { tokens, ...session } = await authService.login({
    ...req.body,
    userAgent: req.headers["user-agent"],
  });
  authService.setAuthCookies(res, tokens.accessToken, tokens.refreshToken);
  return sendSuccess(res, 200, "Logged in successfully.", session);
}

async function refresh(req, res) {
  try {
    const rawRefreshToken = req.cookies?.refreshToken;
    const { tokens, ...session } = await authService.refreshSession({
      rawRefreshToken,
      userAgent: req.headers["user-agent"],
    });
    authService.setAuthCookies(res, tokens.accessToken, tokens.refreshToken);
    return sendSuccess(res, 200, "Session refreshed.", session);
  } catch (err) {
    authService.clearAuthCookies(res);
    throw err;
  }
}

async function logout(req, res) {
  await authService.logout({ rawRefreshToken: req.cookies?.refreshToken });
  authService.clearAuthCookies(res);
  return sendSuccess(res, 200, "Logged out.", { loggedOut: true });
}

async function getMe(req, res) {
  const session = await authService.buildSessionPayload(req.user, req.company);
  return sendSuccess(res, 200, "Session fetched.", session);
}

export {
  registerCompany,
  login,
  refresh,
  logout,
  getMe,
};
export default {
  registerCompany,
  login,
  refresh,
  logout,
  getMe,
};
