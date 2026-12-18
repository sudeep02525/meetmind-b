import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { env } from "../config/env.js";
import { User, Company, Project, ProjectMember } from "../models/index.js";
import {
  USER_ROLES,
  USER_STATUSES,
  PROJECT_ROLES,
  isCompanyAdmin,
  isCompanyManager,
} from "../constants/enums.js";
import { ApiError } from "../utils/ApiError.js";

function extractAccessToken(req) {
  if (req.cookies && req.cookies.accessToken) {
    return req.cookies.accessToken;
  }
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    return authHeader.slice(7).trim();
  }
  return null;
}

async function requireAuth(req, _res, next) {
  try {
    const token = extractAccessToken(req);
    if (!token) {
      return next(ApiError.unauthenticated("Authentication required."));
    }

    let decoded;
    try {
      decoded = jwt.verify(token, env.jwtAccessSecret);
    } catch (err) {
      if (err.name === "TokenExpiredError") {
        return next(ApiError.tokenExpired("Access token expired."));
      }
      return next(ApiError.unauthenticated("Invalid access token."));
    }

    const user = await User.findById(decoded.sub).lean();
    if (!user || user.status !== USER_STATUSES.ACTIVE) {
      return next(ApiError.unauthenticated("Account is inactive or not found."));
    }

    const company = await Company.findById(user.companyId).lean();
    if (!company || !company.isActive) {
      return next(ApiError.unauthenticated("Company workspace is inactive."));
    }

    req.user = user;
    req.company = company;
    return next();
  } catch (err) {
    return next(err);
  }
}

function requireRole(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(ApiError.unauthenticated());
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(ApiError.forbidden("Insufficient company role permissions."));
    }
    return next();
  };
}

/**
 * Loads project scoped to req.user.companyId and verifies membership / project role.
 * Cross-company or nonexistent projects always return 404 NOT_FOUND.
 */
function requireProjectRole(allowedProjectRoles = []) {
  return async (req, _res, next) => {
    try {
      if (!req.user) {
        return next(ApiError.unauthenticated());
      }

      const projectId = req.params.projectId || req.body?.projectId;
      if (!projectId || !mongoose.Types.ObjectId.isValid(projectId)) {
        return next(ApiError.notFound("Project not found."));
      }

      const project = await Project.findOne({
        _id: projectId,
        companyId: req.user.companyId,
      }).lean();

      if (!project) {
        return next(ApiError.notFound("Project not found."));
      }

      req.project = project;

      if (isCompanyAdmin(req.user)) {
        req.projectRole = "manager";
        return next();
      }

      const membership = await ProjectMember.findOne({
        projectId: project._id,
        userId: req.user._id,
      }).lean();

      if (!membership) {
        return next(ApiError.projectAccessDenied("You are not a member of this project."));
      }

      const effectiveRole = isCompanyManager(req.user)
        ? PROJECT_ROLES.MANAGER
        : membership.role;

      const hasAllowedRole =
        allowedProjectRoles.length === 0 ||
        allowedProjectRoles.includes(effectiveRole) ||
        (allowedProjectRoles.includes(PROJECT_ROLES.MANAGER) &&
          effectiveRole === PROJECT_ROLES.ADMIN);

      if (!hasAllowedRole) {
        return next(ApiError.forbidden("Project manager permissions required."));
      }

      req.projectRole = effectiveRole;
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

export {
  requireAuth,
  requireRole,
  requireProjectRole,
};
export default {
  requireAuth,
  requireRole,
  requireProjectRole,
};
