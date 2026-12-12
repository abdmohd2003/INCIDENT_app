import { z } from "zod";

export const registerSchema = z
  .object({
    name: z.string().trim().min(1, "Name is required.").max(100),
    email: z.email("Enter a valid email address."),
    password: z.string().min(12, "Use at least 12 characters.").max(72).refine((value) => new TextEncoder().encode(value).length <= 72, "Use at most 72 UTF-8 bytes."),
    confirmPassword: z.string(),
  })
  .refine((values) => values.password === values.confirmPassword, {
    message: "Passwords do not match.",
    path: ["confirmPassword"],
  });

export type RegisterFormValues = z.infer<typeof registerSchema>;
