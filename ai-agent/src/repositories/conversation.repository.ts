import { supabase } from "../lib/supabase";
import { Conversation } from "../types";

export const conversationRepository = {
  async findById(id: string): Promise<Conversation | null> {
    const { data, error } = await supabase
      .from("conversations")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (error) throw error;
    return data;
  },

  async findByCustomerId(customerId: string): Promise<Conversation[]> {
    const { data, error } = await supabase
      .from("conversations")
      .select("*")
      .eq("customer_id", customerId)
      .order("created_at", { ascending: false });
    if (error) throw error;
    return data || [];
  },

  async findOpenByCustomer(customerId: string, channel: string): Promise<Conversation | null> {
    const { data, error } = await supabase
      .from("conversations")
      .select("*")
      .eq("customer_id", customerId)
      .eq("channel", channel)
      .eq("status", "OPEN")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    return data;
  },

  async create(dto: Pick<Conversation, "customer_id" | "channel">): Promise<Conversation> {
    const { data, error } = await supabase
      .from("conversations")
      .insert({ customer_id: dto.customer_id, channel: dto.channel })
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  async updateStatus(id: string, status: string): Promise<Conversation | null> {
    const { data, error } = await supabase
      .from("conversations")
      .update({ status, updated_at: new Date().toISOString() })
      .eq("id", id)
      .select()
      .single();
    if (error) throw error;
    return data;
  },
};
