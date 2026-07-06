import { supabase } from "../lib/supabase";
import { Message, CreateMessageDto } from "../types";

export const messageRepository = {
  async findByConversationId(conversationId: string): Promise<Message[]> {
    const { data, error } = await supabase
      .from("messages")
      .select("*")
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: true });
    if (error) throw error;
    return data || [];
  },

  async create(conversationId: string, dto: CreateMessageDto): Promise<Message> {
    const { data, error } = await supabase
      .from("messages")
      .insert({ conversation_id: conversationId, ...dto })
      .select()
      .single();
    if (error) throw error;
    return data;
  },
};
