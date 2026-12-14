import express from "express";
import taskController from "../controllers/taskController.js";
import { requireAuth, requireProjectRole } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import {
  createTaskSchema,
  updateTaskSchema,
  patchTaskStatusSchema,
} from "../validators/task.validators.js";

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
router.post("/:taskId/comments", requireAuth, taskController.addComment);
router.delete("/:taskId", requireAuth, taskController.deleteTask);

export default router;
