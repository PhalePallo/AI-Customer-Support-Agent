import { knowledgeService } from "./knowledge-service";
import { messageRepository } from "../repositories/message.repository";
import { aiService } from "./ai-service";
import { memoryService } from "./memory-service";
import { supabase } from "../lib/supabase";
import { buildSystemPrompt } from "../prompts/support-system";

export const ragService = {
  async processUserMessage(conversationId: string, message: string): Promise<string> {
    const searchResults = await knowledgeService.search(message, 5);
    const context = searchResults.map((r) => r.content).join("\n\n");
    const systemPrompt = buildSystemPrompt(context || "No relevant documentation found.");

    const history = memoryService.getHistory(conversationId);
    const messages = [
      { role: "system" as const, content: systemPrompt },
      ...history,
      { role: "user" as const, content: message },
    ];

    const start = Date.now();
    const aiReply = await aiService.chat(messages);
    const latencyMs = Date.now() - start;

    await messageRepository.create(conversationId, { sender_type: "customer", content: message });
    await messageRepository.create(conversationId, { sender_type: "assistant", content: aiReply });

    await supabase.from("agent_logs").insert({
      conversation_id: conversationId,
      action: "rag_reply",
      status: "SUCCESS",
      latency_ms: latencyMs,
      metadata: { message_length: message.length, chunks_used: searchResults.length },
    });

    memoryService.add(conversationId, { role: "user", content: message });
    memoryService.add(conversationId, { role: "assistant", content: aiReply });

    return aiReply;
  },
};
