const express = require("express");
const taskController = require("../controllers/taskController");
const { requireAuth, requireProjectRole } = require("../middleware/auth");
const { validate } = require("../middleware/validate");
const {
  createTaskSchema,
  updateTaskSchema,
  patchTaskStatusSchema,
} = require("../validators/task.validators");

const router = express.Router();

// /summary MUST come before /:taskId
router.get("/summary", requireAuth, taskController.getTaskSummary);

router.get("/", requireAuth, taskController.listTasks);
router.post(
  "/",
  requireAuth,
  validate(createTaskSchema),
  requireProjectRole(),
  taskController.createTask
);

router.get("/:taskId", requireAuth, taskController.getTask);
router.patch("/:taskId", requireAuth, validate(updateTaskSchema), taskController.updateTask);
router.patch(
  "/:taskId/status",
  requireAuth,
  validate(patchTaskStatusSchema),
  taskController.patchTaskStatus
);
router.delete("/:taskId", requireAuth, taskController.deleteTask);

module.exports = router;
