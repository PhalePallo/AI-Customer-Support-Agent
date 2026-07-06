import { supabase } from "../lib/supabase";
import { Customer, CreateCustomerDto } from "../types";

export const customerRepository = {
  async findById(id: string): Promise<Customer | null> {
    const { data, error } = await supabase
      .from("customers")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (error) throw error;
    return data;
  },

  async findByChannel(channel: string, externalId: string): Promise<Customer | null> {
    const { data, error } = await supabase
      .from("customer_channels")
      .select("customer_id, customers(*)")
      .eq("channel", channel)
      .eq("external_id", externalId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    const typed = data as unknown as { customers: Customer };
    return typed.customers;
  },

  async create(dto: CreateCustomerDto): Promise<Customer> {
    const { data, error } = await supabase
      .from("customers")
      .insert({ display_name: dto.display_name })
      .select()
      .single();
    if (error) throw error;
    return data;
  },
};
