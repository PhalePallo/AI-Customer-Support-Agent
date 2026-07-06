import { openai } from "../lib/openai";
import { config } from "../config";

export const embeddingService = {
  async generate(text: string): Promise<number[]> {
    const response = await openai.embeddings.create({
      model: config.EMBEDDING_MODEL,
      input: text,
    });
    return response.data[0]?.embedding || [];
  },
};
