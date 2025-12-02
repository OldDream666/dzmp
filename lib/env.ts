import { z } from "zod";

const envSchema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  ADMIN_API_TOKEN: z.string().min(8, "ADMIN_API_TOKEN must be at least 8 characters"),
  QR_SIGNING_SECRET: z.string().min(16, "QR_SIGNING_SECRET must be at least 16 characters"),
});

let cachedEnv: z.infer<typeof envSchema> | null = null;

export function getServerEnv() {
  if (cachedEnv) {
    return cachedEnv;
  }

  cachedEnv = envSchema.parse({
    DATABASE_URL: process.env.DATABASE_URL,
    ADMIN_API_TOKEN: process.env.ADMIN_API_TOKEN,
    QR_SIGNING_SECRET: process.env.QR_SIGNING_SECRET,
  });

  return cachedEnv;
}
