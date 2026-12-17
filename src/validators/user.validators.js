import { z } from "zod";
import { USER_ROLES, USER_STATUSES } from "../constants/enums.js";
import { passwordSchema } from "./auth.validators.js";

const inviteUserSchema = {
  body: z.object({
    name: z
      .string()
      .trim()
      .min(2, "Name must be at least 2 characters")
      .max(60, "Name must be at most 60 characters"),
    email: z.string().trim().toLowerCase().email("Enter a valid email"),
    role: z
      .enum([USER_ROLES.MEMBER, USER_ROLES.PROJECT_MANAGER, USER_ROLES.COMPANY_ADMIN])
      .default(USER_ROLES.MEMBER),
  }),
};

const acceptInviteSchema = {
  body: z.object({
    token: z.string().trim().min(10, "Invite token is required"),
    name: z
      .string()
      .trim()
      .min(2, "Name must be at least 2 characters")
      .max(60, "Name must be at most 60 characters")
      .optional(),
    password: passwordSchema,
  }),
};

const updateUserSchema = {
  body: z
    .object({
      role: z
        .enum([USER_ROLES.MEMBER, USER_ROLES.PROJECT_MANAGER, USER_ROLES.COMPANY_ADMIN])
        .optional(),
      status: z.enum([USER_STATUSES.ACTIVE, USER_STATUSES.INACTIVE]).optional(),
    })
    .refine((data) => data.role !== undefined || data.status !== undefined, {
      message: "Provide role or status to update.",
    }),
};

const updateMeSchema = {
  body: z.object({
    name: z
      .string()
      .trim()
      .min(2, "Name must be at least 2 characters")
      .max(60, "Name must be at most 60 characters")
      .optional(),
    avatarUrl: z.string().trim().max(500).optional(),
    currentPassword: z.string().optional(),
    newPassword: passwordSchema.optional(),
  }),
};

export {
  inviteUserSchema,
  acceptInviteSchema,
  updateUserSchema,
  updateMeSchema,
};
export default {
  inviteUserSchema,
  acceptInviteSchema,
  updateUserSchema,
  updateMeSchema,
};
