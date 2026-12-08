const { z } = require("zod");
const { TASK_STATUSES, TASK_PRIORITIES } = require("../constants/enums");

const createTaskSchema = {
  body: z.object({
    projectId: z.string().trim().min(1, "Project is required"),
    title: z
      .string()
      .trim()
      .min(3, "Title must be at least 3 characters")
      .max(160, "Title must be at most 160 characters"),
    description: z.string().trim().max(1000).optional().default(""),
    assigneeId: z.string().trim().min(1, "Pick an assignee from this project"),
    dueDate: z.string().nullable().optional(),
    priority: z.enum(Object.values(TASK_PRIORITIES)).default(TASK_PRIORITIES.MEDIUM),
  }),
};

const updateTaskSchema = {
  body: z.object({
    title: z.string().trim().min(3).max(160).optional(),
    description: z.string().trim().max(1000).optional(),
    assigneeId: z.string().trim().min(1).optional(),
    dueDate: z.string().nullable().optional(),
    priority: z.enum(Object.values(TASK_PRIORITIES)).optional(),
    status: z.enum(Object.values(TASK_STATUSES)).optional(),
  }),
};

const patchTaskStatusSchema = {
  body: z.object({
    status: z.enum(Object.values(TASK_STATUSES)),
  }),
};

module.exports = {
  createTaskSchema,
  updateTaskSchema,
  patchTaskStatusSchema,
};
