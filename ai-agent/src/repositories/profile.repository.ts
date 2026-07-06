import { supabase } from "../lib/supabase";
import { AgentProfile } from "../types";

export const profileRepository = {
  async findById(id: string): Promise<AgentProfile | null> {
    const { data, error } = await supabase
      .from("agent_profiles")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (error) throw error;
    return data;
  },

  async create(dto: Pick<AgentProfile, "id" | "display_name" | "role">): Promise<AgentProfile> {
    const { data, error } = await supabase
      .from("agent_profiles")
      .insert(dto)
      .select()
      .single();
    if (error) throw error;
    return data;
  },
};
