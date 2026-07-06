import { supabase } from "../lib/supabase";
import { CustomerChannel, CreateCustomerChannelDto } from "../types";

export const customerChannelRepository = {
  async findByChannel(channel: string, externalId: string): Promise<CustomerChannel | null> {
    const { data, error } = await supabase
      .from("customer_channels")
      .select("*")
      .eq("channel", channel)
      .eq("external_id", externalId)
      .maybeSingle();
    if (error) throw error;
    return data;
  },

  async findByCustomerId(customerId: string): Promise<CustomerChannel[]> {
    const { data, error } = await supabase
      .from("customer_channels")
      .select("*")
      .eq("customer_id", customerId);
    if (error) throw error;
    return data || [];
  },

  async create(dto: CreateCustomerChannelDto): Promise<CustomerChannel> {
    const { data, error } = await supabase
      .from("customer_channels")
      .insert(dto)
      .select()
      .single();
    if (error) throw error;
    return data;
  },
};
