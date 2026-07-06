import { Router, Request, Response, NextFunction } from "express";
import { z } from "zod";
import { conversationService } from "../services/conversation-service";
import { ragService } from "../services/rag-service";
import { validate } from "../middleware/validate";

const router = Router();

const createMessageSchema = z.object({
  sender_type: z.enum(["customer", "assistant", "agent", "system"]),
  content: z.string().min(1, "content is required"),
});

router.get(
  "/conversations/:id/messages",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = req.params.id as string;
      const messages = await conversationService.getMessages(id);
      res.json(messages);
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/conversations/:id/messages",
  validate(createMessageSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = req.params.id as string;
      const { sender_type, content } = req.body;

      if (sender_type !== "customer") {
        return res.status(400).json({ error: "Only customer messages can trigger AI replies" });
      }

      const aiReply = await ragService.processUserMessage(id, content);

      res.status(201).json({
        userMessage: { sender_type: "customer", content },
        aiMessage: { sender_type: "assistant", content: aiReply },
      });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/conversations/:id/ticket",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = req.params.id as string;
      const ticket = await conversationService.getTicket(id);
      if (!ticket) return res.status(404).json({ error: "No ticket found for this conversation" });
      res.json(ticket);
    } catch (err) {
      next(err);
    }
  },
);

export default router;
