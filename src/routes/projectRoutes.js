import express from "express";
import projectController from "../controllers/projectController.js";
import meetingController from "../controllers/meetingController.js";
import { requireAuth, requireRole, requireProjectRole } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { aiLimiter } from "../middleware/rateLimiters.js";
import { audioUpload } from "../middleware/upload.js";
import { USER_ROLES, PROJECT_ROLES } from "../constants/enums.js";
import {
  createProjectSchema,
  updateProjectSchema,
  addProjectMemberSchema,
  updateProjectMemberSchema,
} from "../validators/project.validators.js";

const router = express.Router();

router.get("/", requireAuth, projectController.listProjects);
router.post(
  "/",
  requireAuth,
  requireRole(USER_ROLES.COMPANY_ADMIN, USER_ROLES.PROJECT_MANAGER),
  validate(createProjectSchema),
  projectController.createProject
);

router.get("/:projectId", requireAuth, requireProjectRole(), projectController.getProject);
router.patch(
  "/:projectId",
  requireAuth,
  requireProjectRole([PROJECT_ROLES.MANAGER]),
  validate(updateProjectSchema),
  projectController.updateProject
);
router.delete(
  "/:projectId",
  requireAuth,
  requireRole(USER_ROLES.COMPANY_ADMIN, USER_ROLES.PROJECT_MANAGER),
  requireProjectRole([PROJECT_ROLES.MANAGER]),
  projectController.deleteProject
);

router.get(
  "/:projectId/members",
  requireAuth,
  requireProjectRole(),
  projectController.getProjectMembers
);
router.post(
  "/:projectId/members",
  requireAuth,
  requireProjectRole([PROJECT_ROLES.MANAGER]),
  validate(addProjectMemberSchema),
  projectController.addProjectMember
);
router.patch(
  "/:projectId/members/:userId",
  requireAuth,
  requireProjectRole([PROJECT_ROLES.MANAGER]),
  validate(updateProjectMemberSchema),
  projectController.updateProjectMember
);
router.delete(
  "/:projectId/members/:userId",
  requireAuth,
  requireProjectRole([PROJECT_ROLES.MANAGER]),
  projectController.removeProjectMember
);

router.get(
  "/:projectId/dashboard",
  requireAuth,
  requireProjectRole(),
  projectController.getProjectDashboard
);

router.get(
  "/:projectId/reports",
  requireAuth,
  requireProjectRole(),
  projectController.getProjectReport
);

router.post(
  "/:projectId/meetings",
  requireAuth,
  aiLimiter,
  requireProjectRole(),
  audioUpload.single("audio"),
  meetingController.createMeeting
);
router.get(
  "/:projectId/meetings",
  requireAuth,
  requireProjectRole(),
  meetingController.listProjectMeetings
);

export default router;
