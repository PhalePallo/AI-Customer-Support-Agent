import OpenAI from "openai";
import { config } from "../config";

export const openai = new OpenAI({
  baseURL: config.OPENROUTER_BASE_URL,
  apiKey: config.OPENROUTER_API_KEY,
});
