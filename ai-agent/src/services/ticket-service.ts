import { ticketRepository } from "../repositories/ticket.repository";
import { conversationRepository } from "../repositories/conversation.repository";
import { CreateTicketDto, UpdateTicketDto, Ticket } from "../types";
import { AppError } from "../middleware/error-handler";

export const ticketService = {
  async getAll(): Promise<Ticket[]> {
    return ticketRepository.getAll();
  },

  async getById(id: string): Promise<Ticket> {
    const ticket = await ticketRepository.findById(id);
    if (!ticket) throw new AppError(404, "Ticket not found");
    return ticket;
  },

  async create(dto: CreateTicketDto): Promise<Ticket> {
    const conversation = await conversationRepository.findById(dto.conversation_id);
    if (!conversation) throw new AppError(404, "Conversation not found");
    return ticketRepository.create(dto);
  },

  async update(id: string, dto: UpdateTicketDto): Promise<Ticket> {
    const ticket = await ticketRepository.update(id, dto);
    if (!ticket) throw new AppError(404, "Ticket not found");
    return ticket;
  },
};
