import { Router, Request, Response, NextFunction } from "express";
import { z } from "zod";
import { supabase } from "../lib/supabase";
import { profileRepository } from "../repositories/profile.repository";
import { requireAuth } from "../middleware/auth";
import { validate } from "../middleware/validate";
import { AGENT_ROLE } from "../constants";

const router = Router();

const signupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  display_name: z.string().min(1),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

router.post(
  "/auth/signup",
  validate(signupSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { email, password, display_name } = req.body;

      const { data: authData, error: signUpError } = await supabase.auth.signUp({
        email,
        password,
      });

      if (signUpError) {
        res.status(400).json({ error: signUpError.message });
        return;
      }

      if (!authData.user) {
        res.status(500).json({ error: "Failed to create user" });
        return;
      }

      const profile = await profileRepository.create({
        id: authData.user.id,
        display_name,
        role: AGENT_ROLE.AGENT,
      });

      res.status(201).json({
        user: { id: authData.user.id, email: authData.user.email },
        profile,
      });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/auth/login",
  validate(loginSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { email, password } = req.body;

      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error) {
        res.status(401).json({ error: error.message });
        return;
      }

      res.json({
        user: { id: data.user.id, email: data.user.email },
        session: {
          access_token: data.session.access_token,
          refresh_token: data.session.refresh_token,
          expires_at: data.session.expires_at,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/auth/logout",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { error } = await supabase.auth.signOut();
      if (error) {
        res.status(500).json({ error: error.message });
        return;
      }
      res.json({ message: "Logged out successfully" });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/auth/me",
  requireAuth,
  async (req: Request, res: Response) => {
    res.json({ agent: req.agent });
  },
);

export default router;
