import { Request, Response, NextFunction } from "express";
import { supabase } from "../lib/supabase";
import { profileRepository } from "../repositories/profile.repository";

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const header = req.headers.authorization;
    if (!header?.startsWith("Bearer ")) {
      res.status(401).json({ error: "Missing or invalid authorization header" });
      return;
    }

    const token = header.slice(7);
    const { data, error } = await supabase.auth.getUser(token);

    if (error || !data.user) {
      res.status(401).json({ error: "Invalid or expired token" });
      return;
    }

    const profile = await profileRepository.findById(data.user.id);
    if (!profile) {
      res.status(403).json({ error: "Agent profile not found" });
      return;
    }

    req.agent = profile;
    next();
  } catch (err) {
    next(err);
  }
}
