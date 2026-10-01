import { z } from "zod";
import { UserSchema } from "./schemas.js";

// Admin dashboard login (verified by the worker, which issues a JWT).
export const LoginRequestSchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const LoginResponseSchema = z.object({
  token: z.string(),
  user: UserSchema.omit({ pin_hash: true }),
});
export type LoginResponse = z.infer<typeof LoginResponseSchema>;
