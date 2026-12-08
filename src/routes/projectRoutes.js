const express = require("express");
const projectController = require("../controllers/projectController");
const meetingController = require("../controllers/meetingController");
const { requireAuth, requireRole, requireProjectRole } = require("../middleware/auth");
const { validate } = require("../middleware/validate");
const { aiLimiter } = require("../middleware/rateLimiters");
const { audioUpload } = require("../middleware/upload");
const { USER_ROLES, PROJECT_ROLES } = require("../constants/enums");
const {
  createProjectSchema,
  updateProjectSchema,
  addProjectMemberSchema,
  updateProjectMemberSchema,
} = require("../validators/project.validators");

const router = express.Router();

router.get("/", requireAuth, projectController.listProjects);
router.post(
  "/",
  requireAuth,
  requireRole(USER_ROLES.COMPANY_ADMIN),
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
  requireRole(USER_ROLES.COMPANY_ADMIN),
  requireProjectRole(),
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

module.exports = router;
