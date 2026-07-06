import { Router, Request, Response } from "express";
import { wahaClient } from "../lib/waha";
import { customerRepository } from "../repositories/customer.repository";
import { customerChannelRepository } from "../repositories/customer-channel.repository";
import { conversationRepository } from "../repositories/conversation.repository";
import { ragService } from "../services/rag-service";
import { CHANNEL } from "../constants";

const router = Router();

router.post("/webhooks/waha", async (req: Request, res: Response) => {
  try {
    const { payload } = req.body;
    if (!payload || !payload.body || !payload.from) {
      return res.status(400).json({ error: "Invalid WAHA payload" });
    }

    const whatsappId: string = payload.from;
    const messageBody: string = payload.body;
    const senderName = payload.senderName || whatsappId;

    let customer = await customerRepository.findByChannel(CHANNEL.WHATSAPP, whatsappId);

    if (!customer) {
      customer = await customerRepository.create({ display_name: senderName });
      await customerChannelRepository.create({
        customer_id: customer.id,
        channel: CHANNEL.WHATSAPP,
        external_id: whatsappId,
        is_primary: true,
        verified: true,
      });
    }

    let conversation = await conversationRepository.findOpenByCustomer(customer.id, CHANNEL.WHATSAPP);

    if (!conversation) {
      conversation = await conversationRepository.create({
        customer_id: customer.id,
        channel: CHANNEL.WHATSAPP,
      });
    }

    const aiReply = await ragService.processUserMessage(conversation.id, messageBody);

    const cleanNumber = whatsappId.replace(/[^0-9]/g, "");
    await wahaClient.sendText(cleanNumber, aiReply);

    res.json({ status: "ok", conversationId: conversation.id });
  } catch (err) {
    console.error("WAHA webhook error:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
