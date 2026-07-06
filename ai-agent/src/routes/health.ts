import { Router, Request, Response } from "express";
import { supabase } from "../lib/supabase";

const router = Router();

router.get("/health", async (_req: Request, res: Response) => {
  try {
    const { error } = await supabase.from("customers").select("id").limit(1);
    if (error) throw error;
    res.json({ status: "ok", database: "connected" });
  } catch {
    res.status(503).json({ status: "error", database: "disconnected" });
  }
});

export default router;
