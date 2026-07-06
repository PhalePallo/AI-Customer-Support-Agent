export interface Customer {
  id: string;
  display_name: string;
  created_at: string;
  updated_at: string;
}

export interface CreateCustomerDto {
  display_name: string;
}

export interface CustomerChannel {
  id: string;
  customer_id: string;
  channel: string;
  external_id: string;
  is_primary: boolean;
  verified: boolean;
  created_at: string;
}

export interface CreateCustomerChannelDto {
  customer_id: string;
  channel: string;
  external_id: string;
  is_primary?: boolean;
  verified?: boolean;
}

export interface AgentProfile {
  id: string;
  display_name: string;
  role: string;
  avatar_url: string | null;
  created_at: string;
}

export interface Conversation {
  id: string;
  customer_id: string;
  channel: string;
  status: string;
  summary: string | null;
  created_at: string;
  updated_at: string;
}

export interface Message {
  id: string;
  conversation_id: string;
  sender_type: string;
  content: string;
  model: string | null;
  tokens_prompt: number | null;
  tokens_completion: number | null;
  latency_ms: number | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface CreateMessageDto {
  sender_type: string;
  content: string;
  model?: string;
  tokens_prompt?: number;
  tokens_completion?: number;
  latency_ms?: number;
  metadata?: Record<string, unknown>;
}

export interface Ticket {
  id: string;
  conversation_id: string;
  assigned_agent_id: string | null;
  status: string;
  priority: string;
  category: string | null;
  resolution: string | null;
  created_at: string;
  resolved_at: string | null;
  updated_at: string;
}

export interface CreateTicketDto {
  conversation_id: string;
  assigned_agent_id?: string;
  status?: string;
  priority?: string;
  category?: string;
}

export interface UpdateTicketDto {
  status?: string;
  priority?: string;
  category?: string;
  resolution?: string;
  assigned_agent_id?: string;
}

export interface KnowledgeDocument {
  id: string;
  title: string;
  source: string | null;
  file_name: string | null;
  file_type: string | null;
  checksum: string | null;
  created_at: string;
  updated_at: string;
}

export interface KnowledgeChunk {
  id: string;
  document_id: string;
  chunk_number: number;
  content: string;
  embedding: number[] | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface CreateKnowledgeDocumentDto {
  title: string;
  source?: string;
  file_name?: string;
  file_type?: string;
}

export interface MatchResult {
  id: string;
  document_id: string;
  chunk_number: number;
  content: string;
  similarity: number;
  metadata: Record<string, unknown>;
}

export interface ChatMessage {
  role: "user" | "assistant" | "system";
  content: string;
}

export interface AgentLog {
  id: string;
  conversation_id: string;
  action: string;
  status: string;
  latency_ms: number | null;
  metadata: Record<string, unknown>;
  created_at: string;
}
