import { AgentProfile } from ".";

declare global {
  namespace Express {
    interface Request {
      agent?: AgentProfile;
    }
  }
}
