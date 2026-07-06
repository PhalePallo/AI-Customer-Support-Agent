import { Router, Request, Response, NextFunction } from "express";
import { z } from "zod";
import { ticketService } from "../services/ticket-service";
import { validate } from "../middleware/validate";

const router = Router();

const createTicketSchema = z.object({
  conversation_id: z.string().uuid(),
  assigned_agent_id: z.string().uuid().optional(),
  status: z.string().optional(),
  priority: z.string().optional(),
  category: z.string().optional(),
});

const updateTicketSchema = z.object({
  status: z.string().optional(),
  priority: z.string().optional(),
  category: z.string().optional(),
  resolution: z.string().optional(),
  assigned_agent_id: z.string().uuid().optional(),
});

router.get("/tickets", async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const tickets = await ticketService.getAll();
    res.json(tickets);
  } catch (err) {
    next(err);
  }
});

router.get("/tickets/:id", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const ticket = await ticketService.getById(id);
    res.json(ticket);
  } catch (err) {
    next(err);
  }
});

router.post("/tickets", validate(createTicketSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const ticket = await ticketService.create(req.body);
    res.status(201).json(ticket);
  } catch (err) {
    next(err);
  }
});

router.patch("/tickets/:id", validate(updateTicketSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const ticket = await ticketService.update(id, req.body);
    res.json(ticket);
  } catch (err) {
    next(err);
  }
});

export default router;
