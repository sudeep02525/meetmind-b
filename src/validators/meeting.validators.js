import { z } from "zod";
import {
  DECISION_STATUSES,
  ACTION_ITEM_STATUSES,
  TASK_PRIORITIES,
} from "../constants/enums.js";

const updateMeetingMetaSchema = {
  body: z
    .object({
      title: z
        .string()
        .trim()
        .min(3, "Title must be at least 3 characters")
        .max(120, "Title must be at most 120 characters")
        .optional(),
      agenda: z.string().trim().max(500).optional(),
      meetingDate: z.string().datetime().optional(),
    })
    .refine(
      (d) => d.title !== undefined || d.agenda !== undefined || d.meetingDate !== undefined,
      { message: "Provide at least one field to update." }
    ),
};

const decisionPatchSchema = z.object({
  _id: z.string().min(1),
  text: z.string().trim().min(1).optional(),
  status: z.enum(Object.values(DECISION_STATUSES)).optional(),
});

const actionItemPatchSchema = z.object({
  _id: z.string().min(1),
  title: z.string().trim().min(1).max(160).optional(),
  description: z.string().trim().max(1000).optional(),
  ownerUserId: z.string().nullable().optional(),
  dueDate: z.string().nullable().optional(),
  priority: z.enum(Object.values(TASK_PRIORITIES)).optional(),
  status: z.enum(Object.values(ACTION_ITEM_STATUSES)).optional(),
});

const updateInsightsSchema = {
  body: z.object({
    summary: z.string().trim().max(1200).optional(),
    highlights: z
      .array(
        z.object({
          _id: z.string().optional(),
          text: z.string().trim().min(1),
        })
      )
      .optional(),
    decisions: z.array(decisionPatchSchema).optional(),
    openQuestions: z
      .array(
        z.object({
          _id: z.string().min(1),
          text: z.string().trim().min(1).optional(),
          status: z.enum(Object.values(DECISION_STATUSES)).optional(),
        })
      )
      .optional(),
    actionItems: z.array(actionItemPatchSchema).optional(),
  }),
};

const approveMeetingSchema = {
  body: z
    .object({
      summary: z.string().trim().max(1200).optional(),
      decisions: z.array(decisionPatchSchema).optional(),
      actionItems: z.array(actionItemPatchSchema).optional(),
    })
    .optional()
    .default({}),
};

export {
  updateMeetingMetaSchema,
  updateInsightsSchema,
  approveMeetingSchema,
};
export default {
  updateMeetingMetaSchema,
  updateInsightsSchema,
  approveMeetingSchema,
};
