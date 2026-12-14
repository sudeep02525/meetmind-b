import { z } from "zod";

const updateCompanySchema = {
  body: z.object({
    name: z
      .string()
      .trim()
      .min(2, "Company name must be at least 2 characters")
      .max(80, "Company name must be at most 80 characters")
      .optional(),
    timezone: z.string().trim().min(2).max(60).optional(),
    logoUrl: z
      .string()
      .trim()
      .refine(
        (val) => {
          if (!val) return true;
          try {
            new URL(val);
            return true;
          } catch {
            return false;
          }
        },
        { message: "Enter a valid URL" }
      )
      .optional(),
  }),
};

export { updateCompanySchema };
export default { updateCompanySchema };
