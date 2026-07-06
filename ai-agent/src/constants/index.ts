// =============================================================================
// Database Enum Constants
// =============================================================================
// These constants mirror the CHECK constraints defined in infra/init.sql.
// Import them instead of using literal strings to prevent typos and ensure
// consistency between application code and database constraints.
// =============================================================================

export const CONVERSATION_STATUS = {
  OPEN: "OPEN",
  WAITING: "WAITING",
  ESCALATED: "ESCALATED",
  CLOSED: "CLOSED",
} as const;

export type ConversationStatus =
  (typeof CONVERSATION_STATUS)[keyof typeof CONVERSATION_STATUS];

export const TICKET_STATUS = {
  OPEN: "OPEN",
  IN_PROGRESS: "IN_PROGRESS",
  RESOLVED: "RESOLVED",
  CLOSED: "CLOSED",
} as const;

export type TicketStatus =
  (typeof TICKET_STATUS)[keyof typeof TICKET_STATUS];

export const TICKET_PRIORITY = {
  LOW: "LOW",
  MEDIUM: "MEDIUM",
  HIGH: "HIGH",
  URGENT: "URGENT",
} as const;

export type TicketPriority =
  (typeof TICKET_PRIORITY)[keyof typeof TICKET_PRIORITY];

export const SENDER_TYPE = {
  CUSTOMER: "customer",
  ASSISTANT: "assistant",
  AGENT: "agent",
  SYSTEM: "system",
} as const;

export type SenderType =
  (typeof SENDER_TYPE)[keyof typeof SENDER_TYPE];

export const CHANNEL = {
  WHATSAPP: "whatsapp",
  EMAIL: "email",
  WEBCHAT: "webchat",
} as const;

export type Channel =
  (typeof CHANNEL)[keyof typeof CHANNEL];

export const AGENT_ROLE = {
  AGENT: "agent",
  ADMIN: "admin",
  SUPERADMIN: "superadmin",
} as const;

export type AgentRole =
  (typeof AGENT_ROLE)[keyof typeof AGENT_ROLE];

export const AGENT_LOG_STATUS = {
  SUCCESS: "SUCCESS",
  ERROR: "ERROR",
  RETRY: "RETRY",
  TIMEOUT: "TIMEOUT",
} as const;

export type AgentLogStatus =
  (typeof AGENT_LOG_STATUS)[keyof typeof AGENT_LOG_STATUS];

export const EMBEDDING_DIMENSION = 1536;
