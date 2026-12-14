import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { Company, User, RefreshToken, ProjectMember } from "../models/index.js";
import { USER_ROLES, USER_STATUSES } from "../constants/enums.js";
import { ApiError } from "../utils/ApiError.js";
import { sha256, generateOpaqueToken, slugify } from "../utils/crypto.js";

function sanitizeUser(userDoc) {
  return {
    _id: String(userDoc._id),
    companyId: String(userDoc.companyId),
    name: userDoc.name,
    email: userDoc.email,
    role: userDoc.role,
    status: userDoc.status,
    avatarUrl: userDoc.avatarUrl || "",
    lastLoginAt: userDoc.lastLoginAt || null,
  };
}

function sanitizeCompany(companyDoc) {
  return {
    _id: String(companyDoc._id),
    name: companyDoc.name,
    slug: companyDoc.slug,
    logoUrl: companyDoc.logoUrl || "",
    timezone: companyDoc.timezone || "Asia/Kolkata",
  };
}

function signAccessToken(user) {
  return jwt.sign(
    {
      sub: String(user._id),
      companyId: String(user.companyId),
      role: user.role,
    },
    env.jwtAccessSecret,
    { expiresIn: env.jwtAccessTtl }
  );
}

function signRefreshToken(user) {
  return jwt.sign(
    {
      sub: String(user._id),
      jti: generateOpaqueToken(16),
    },
    env.jwtRefreshSecret,
    { expiresIn: `${env.jwtRefreshTtlDays}d` }
  );
}

async function createSessionTokens(user, userAgent = "") {
  const accessToken = signAccessToken(user);
  const refreshToken = signRefreshToken(user);
  const expiresAt = new Date(Date.now() + env.jwtRefreshTtlDays * 24 * 60 * 60 * 1000);

  await RefreshToken.create({
    userId: user._id,
    tokenHash: sha256(refreshToken),
    userAgent: String(userAgent || "").slice(0, 250),
    expiresAt,
  });

  return { accessToken, refreshToken };
}

function setAuthCookies(res, accessToken, refreshToken) {
  const maxAgeRefresh = env.jwtRefreshTtlDays * 24 * 60 * 60 * 1000;
  const baseCookieOpts = {
    sameSite: env.cookieSameSite,
    secure: env.cookieSecure,
    path: "/",
  };

  res.cookie("accessToken", accessToken, {
    ...baseCookieOpts,
    httpOnly: true,
    maxAge: 15 * 60 * 1000,
  });

  res.cookie("refreshToken", refreshToken, {
    ...baseCookieOpts,
    httpOnly: true,
    maxAge: maxAgeRefresh,
  });

  res.cookie("mm_session", "1", {
    ...baseCookieOpts,
    httpOnly: false,
    maxAge: maxAgeRefresh,
  });
}

function clearAuthCookies(res) {
  const baseCookieOpts = {
    sameSite: env.cookieSameSite,
    secure: env.cookieSecure,
    path: "/",
  };
  res.clearCookie("accessToken", { ...baseCookieOpts, httpOnly: true });
  res.clearCookie("refreshToken", { ...baseCookieOpts, httpOnly: true });
  res.clearCookie("mm_session", { ...baseCookieOpts, httpOnly: false });
}

async function buildSessionPayload(user, company) {
  const memberships = await ProjectMember.find({ userId: user._id })
    .select("projectId role")
    .lean();

  return {
    user: sanitizeUser(user),
    company: sanitizeCompany(company),
    memberships: memberships.map((m) => ({
      projectId: String(m.projectId),
      role: m.role,
    })),
  };
}

async function generateUniqueCompanySlug(name) {
  const base = slugify(name) || "company";
  let candidate = base;
  let suffix = 1;
  while (await Company.exists({ slug: candidate })) {
    suffix += 1;
    candidate = `${base}-${suffix}`;
  }
  return candidate;
}

async function registerCompany({ companyName, adminName, email, password, userAgent }) {
  const existing = await User.findOne({ email: email.toLowerCase() }).lean();
  if (existing) {
    throw ApiError.duplicate("Email is already registered.", [
      { field: "email", message: "An account with this email already exists." },
    ]);
  }

  const slug = await generateUniqueCompanySlug(companyName);
  const company = await Company.create({
    name: companyName,
    slug,
    timezone: "Asia/Kolkata",
  });

  const passwordHash = await bcrypt.hash(password, 10);
  const user = await User.create({
    companyId: company._id,
    name: adminName,
    email: email.toLowerCase(),
    passwordHash,
    role: USER_ROLES.COMPANY_ADMIN,
    status: USER_STATUSES.ACTIVE,
    lastLoginAt: new Date(),
  });

  company.createdBy = user._id;
  await company.save();

  const tokens = await createSessionTokens(user, userAgent);
  const session = await buildSessionPayload(user, company);
  return { ...session, tokens };
}

async function login({ email, password, userAgent }) {
  const user = await User.findOne({ email: email.toLowerCase() }).select("+passwordHash");
  if (!user || !user.passwordHash) {
    throw ApiError.unauthenticated("Email or password is incorrect.");
  }

  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) {
    throw ApiError.unauthenticated("Email or password is incorrect.");
  }

  if (user.status !== USER_STATUSES.ACTIVE) {
    throw ApiError.forbidden("Your account is not active. Please contact your admin.");
  }

  const company = await Company.findById(user.companyId);
  if (!company || !company.isActive) {
    throw ApiError.forbidden("Company workspace is inactive.");
  }

  user.lastLoginAt = new Date();
  await user.save();

  const tokens = await createSessionTokens(user, userAgent);
  const session = await buildSessionPayload(user, company);
  return { ...session, tokens };
}

async function refreshSession({ rawRefreshToken, userAgent }) {
  if (!rawRefreshToken) {
    throw ApiError.tokenExpired("Refresh token missing.");
  }

  let decoded;
  try {
    decoded = jwt.verify(rawRefreshToken, env.jwtRefreshSecret);
  } catch {
    throw ApiError.tokenExpired("Refresh token expired or invalid.");
  }

  const currentHash = sha256(rawRefreshToken);
  const stored = await RefreshToken.findOne({ tokenHash: currentHash });

  if (!stored || stored.revokedAt || stored.expiresAt <= new Date()) {
    // Reuse detection: if token was already rotated, revoke all user sessions
    if (stored && stored.revokedAt) {
      await RefreshToken.updateMany(
        { userId: stored.userId, revokedAt: null },
        { $set: { revokedAt: new Date() } }
      );
    }
    throw ApiError.tokenExpired("Refresh token revoked or expired.");
  }

  const user = await User.findById(decoded.sub);
  if (!user || user.status !== USER_STATUSES.ACTIVE) {
    throw ApiError.unauthenticated("Account is inactive.");
  }

  const company = await Company.findById(user.companyId);
  if (!company || !company.isActive) {
    throw ApiError.unauthenticated("Company workspace is inactive.");
  }

  const accessToken = signAccessToken(user);
  const newRefreshToken = signRefreshToken(user);
  const newHash = sha256(newRefreshToken);

  stored.revokedAt = new Date();
  stored.replacedByHash = newHash;
  await stored.save();

  await RefreshToken.create({
    userId: user._id,
    tokenHash: newHash,
    userAgent: String(userAgent || "").slice(0, 250),
    expiresAt: new Date(Date.now() + env.jwtRefreshTtlDays * 24 * 60 * 60 * 1000),
  });

  const session = await buildSessionPayload(user, company);
  return {
    ...session,
    tokens: { accessToken, refreshToken: newRefreshToken },
  };
}

async function logout({ rawRefreshToken }) {
  if (rawRefreshToken) {
    await RefreshToken.updateOne(
      { tokenHash: sha256(rawRefreshToken), revokedAt: null },
      { $set: { revokedAt: new Date() } }
    );
  }
}

export {
  sanitizeUser,
  sanitizeCompany,
  createSessionTokens,
  setAuthCookies,
  clearAuthCookies,
  buildSessionPayload,
  registerCompany,
  login,
  refreshSession,
  logout,
};
export default {
  sanitizeUser,
  sanitizeCompany,
  createSessionTokens,
  setAuthCookies,
  clearAuthCookies,
  buildSessionPayload,
  registerCompany,
  login,
  refreshSession,
  logout,
};
