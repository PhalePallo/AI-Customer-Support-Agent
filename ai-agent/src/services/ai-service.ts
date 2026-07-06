import { openai } from "../lib/openai";
import { ChatMessage } from "../types";
import { config } from "../config";

export const aiService = {
  async chat(messages: ChatMessage[]): Promise<string> {
    const response = await openai.chat.completions.create({
      model: config.CHAT_MODEL,
      messages: messages as any,
    });
    return response.choices[0]?.message?.content || "";
  },
};
