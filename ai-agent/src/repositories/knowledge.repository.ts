import { supabase } from "../lib/supabase";
import { KnowledgeDocument, KnowledgeChunk, CreateKnowledgeDocumentDto, MatchResult } from "../types";

export const knowledgeRepository = {
  async getAllDocuments(): Promise<KnowledgeDocument[]> {
    const { data, error } = await supabase
      .from("knowledge_documents")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) throw error;
    return data || [];
  },

  async findDocumentById(id: string): Promise<KnowledgeDocument | null> {
    const { data, error } = await supabase
      .from("knowledge_documents")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (error) throw error;
    return data;
  },

  async createDocument(dto: CreateKnowledgeDocumentDto): Promise<KnowledgeDocument> {
    const { data, error } = await supabase
      .from("knowledge_documents")
      .insert(dto)
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  async deleteDocument(id: string): Promise<void> {
    const { error } = await supabase
      .from("knowledge_documents")
      .delete()
      .eq("id", id);
    if (error) throw error;
  },

  async createChunk(dto: {
    document_id: string;
    chunk_number: number;
    content: string;
    embedding?: number[];
    metadata?: Record<string, unknown>;
  }): Promise<KnowledgeChunk> {
    const { data, error } = await supabase
      .from("knowledge_chunks")
      .insert({
        document_id: dto.document_id,
        chunk_number: dto.chunk_number,
        content: dto.content,
        embedding: dto.embedding,
        metadata: dto.metadata || {},
      })
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  async matchChunks(
    embedding: number[],
    matchThreshold = 0.75,
    matchCount = 5,
  ): Promise<MatchResult[]> {
    const { data, error } = await supabase.rpc("match_knowledge_chunks", {
      query_embedding: embedding,
      match_threshold: matchThreshold,
      match_count: matchCount,
    });
    if (error) throw error;
    return (data || []) as MatchResult[];
  },
};
