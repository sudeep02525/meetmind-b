import { z } from "zod";

const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .regex(/[A-Za-z]/, "Include at least one letter")
  .regex(/[0-9]/, "Include at least one number");

const registerCompanySchema = {
  body: z.object({
    companyName: z
      .string()
      .trim()
      .min(2, "Company name must be at least 2 characters")
      .max(80, "Company name must be at most 80 characters"),
    adminName: z
      .string()
      .trim()
      .min(2, "Your name must be at least 2 characters")
      .max(60, "Your name must be at most 60 characters"),
    email: z.string().trim().toLowerCase().email("Enter a valid email"),
    password: passwordSchema,
  }),
};

const loginSchema = {
  body: z.object({
    email: z.string().trim().toLowerCase().email("Enter a valid email"),
    password: z.string().min(1, "Password is required"),
  }),
};

export {
  passwordSchema,
  registerCompanySchema,
  loginSchema,
};
export default {
  passwordSchema,
  registerCompanySchema,
  loginSchema,
};
