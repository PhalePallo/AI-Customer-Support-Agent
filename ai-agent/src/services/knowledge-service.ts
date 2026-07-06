import { knowledgeRepository } from "../repositories/knowledge.repository";
import { embeddingService } from "./embedding-service";
import { CreateKnowledgeDocumentDto, MatchResult } from "../types";
import { AppError } from "../middleware/error-handler";

export const knowledgeService = {
  async getAll() {
    return knowledgeRepository.getAllDocuments();
  },

  async getById(id: string) {
    const doc = await knowledgeRepository.findDocumentById(id);
    if (!doc) throw new AppError(404, "Knowledge document not found");
    return doc;
  },

  async create(dto: CreateKnowledgeDocumentDto) {
    const doc = await knowledgeRepository.createDocument(dto);
    const embedding = await embeddingService.generate(dto.title);
    await knowledgeRepository.createChunk({
      document_id: doc.id,
      chunk_number: 0,
      content: dto.title,
      embedding,
    });
    return doc;
  },

  async createWithChunks(title: string, chunks: string[]) {
    const doc = await knowledgeRepository.createDocument({ title });
    for (let i = 0; i < chunks.length; i++) {
      const embedding = await embeddingService.generate(chunks[i]);
      await knowledgeRepository.createChunk({
        document_id: doc.id,
        chunk_number: i,
        content: chunks[i],
        embedding,
      });
    }
    return doc;
  },

  async search(query: string, limit = 5): Promise<MatchResult[]> {
    const embedding = await embeddingService.generate(query);
    return knowledgeRepository.matchChunks(embedding, 0.75, limit);
  },

  async delete(id: string) {
    const doc = await knowledgeRepository.findDocumentById(id);
    if (!doc) throw new AppError(404, "Knowledge document not found");
    await knowledgeRepository.deleteDocument(id);
  },
};
