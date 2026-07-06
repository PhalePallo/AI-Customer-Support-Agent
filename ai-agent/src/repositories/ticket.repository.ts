import { supabase } from "../lib/supabase";
import { Ticket, CreateTicketDto, UpdateTicketDto } from "../types";

export const ticketRepository = {
  async getAll(): Promise<Ticket[]> {
    const { data, error } = await supabase
      .from("tickets")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) throw error;
    return data || [];
  },

  async findById(id: string): Promise<Ticket | null> {
    const { data, error } = await supabase
      .from("tickets")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (error) throw error;
    return data;
  },

  async findByConversationId(conversationId: string): Promise<Ticket | null> {
    const { data, error } = await supabase
      .from("tickets")
      .select("*")
      .eq("conversation_id", conversationId)
      .maybeSingle();
    if (error) throw error;
    return data;
  },

  async create(dto: CreateTicketDto): Promise<Ticket> {
    const { data, error } = await supabase
      .from("tickets")
      .insert(dto)
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  async update(id: string, dto: UpdateTicketDto): Promise<Ticket | null> {
    const updateData: Record<string, unknown> = { ...dto };
    if (dto.status === "RESOLVED" || dto.status === "CLOSED") {
      updateData.resolved_at = new Date().toISOString();
    }
    const { data, error } = await supabase
      .from("tickets")
      .update(updateData)
      .eq("id", id)
      .select()
      .single();
    if (error) throw error;
    return data;
  },
};
