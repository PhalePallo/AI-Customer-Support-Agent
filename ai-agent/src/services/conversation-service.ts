import { conversationRepository } from "../repositories/conversation.repository";
import { messageRepository } from "../repositories/message.repository";
import { ticketRepository } from "../repositories/ticket.repository";
import { Conversation, Message, CreateMessageDto } from "../types";

export const conversationService = {
  async getById(id: string): Promise<Conversation | null> {
    return conversationRepository.findById(id);
  },

  async getByCustomerId(customerId: string): Promise<Conversation[]> {
    return conversationRepository.findByCustomerId(customerId);
  },

  async getMessages(conversationId: string): Promise<Message[]> {
    return messageRepository.findByConversationId(conversationId);
  },

  async getTicket(conversationId: string) {
    return ticketRepository.findByConversationId(conversationId);
  },
};
