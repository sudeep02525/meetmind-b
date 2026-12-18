import { z } from "zod";
import { PROJECT_ROLES, PROJECT_STATUSES } from "../constants/enums.js";

const createProjectSchema = {
  body: z.object({
    name: z
      .string()
      .trim()
      .min(2, "Project name must be at least 2 characters")
      .max(80, "Project name must be at most 80 characters"),
    key: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{2,6}$/, "Key must be 2–6 uppercase letters or digits"),
    description: z
      .string()
      .trim()
      .max(500, "Description must be at most 500 characters")
      .optional()
      .default(""),
  }),
};

const updateProjectSchema = {
  body: z
    .object({
      name: z
        .string()
        .trim()
        .min(2, "Project name must be at least 2 characters")
        .max(80, "Project name must be at most 80 characters")
        .optional(),
      description: z
        .string()
        .trim()
        .max(500, "Description must be at most 500 characters")
        .optional(),
      status: z.enum([PROJECT_STATUSES.ACTIVE, PROJECT_STATUSES.ARCHIVED]).optional(),
    })
    .refine(
      (data) =>
        data.name !== undefined || data.description !== undefined || data.status !== undefined,
      { message: "Provide at least one field to update." }
    ),
};

const addProjectMemberSchema = {
  body: z.object({
    userId: z.string().trim().min(1, "userId is required"),
    role: z
      .enum([PROJECT_ROLES.MEMBER, PROJECT_ROLES.MANAGER, PROJECT_ROLES.ADMIN])
      .default(PROJECT_ROLES.MEMBER),
  }),
};

const updateProjectMemberSchema = {
  body: z.object({
    role: z.enum([PROJECT_ROLES.MEMBER, PROJECT_ROLES.MANAGER, PROJECT_ROLES.ADMIN]),
  }),
};

export {
  createProjectSchema,
  updateProjectSchema,
  addProjectMemberSchema,
  updateProjectMemberSchema,
};
export default {
  createProjectSchema,
  updateProjectSchema,
  addProjectMemberSchema,
  updateProjectMemberSchema,
};
