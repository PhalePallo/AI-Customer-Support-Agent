import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  PORT: z.coerce.number().default(8000),
  DATABASE_URL: z.string(),
  SUPABASE_URL: z.string().url().default("https://geguxfzpvpqyclhnzlqq.supabase.co"),
  SUPABASE_SERVICE_KEY: z.string().min(1, "SUPABASE_SERVICE_KEY is required"),
  OPENROUTER_API_KEY: z.string().min(1, "OPENROUTER_API_KEY is required"),
  OPENROUTER_BASE_URL: z.string().url().default("https://openrouter.ai/api/v1"),
  WAHA_BASE_URL: z.string().url().default("http://waha:3000"),
  CHAT_MODEL: z.string().default("google/gemini-2.0-flash-001"),
  EMBEDDING_MODEL: z.string().default("text-embedding-3-small"),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid environment variables:", parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const config = parsed.data;
