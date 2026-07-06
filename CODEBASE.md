# Codebase Documentation

## Table of Contents

1. [Project Overview](#project-overview)
2. [Project Structure](#project-structure)
3. [Design Philosophy](#design-philosophy)
4. [Layer-by-Layer Breakdown](#layer-by-layer-breakdown)
   - [Configuration Layer](#configuration-layer)
   - [Library Layer](#library-layer)
   - [Repository Layer](#repository-layer)
   - [Service Layer](#service-layer)
   - [Prompt Layer](#prompt-layer)
   - [Route Layer](#route-layer)
   - [Middleware Layer](#middleware-layer)
5. [Database Schema](#database-schema)
6. [Data Flow](#data-flow)
7. [Infrastructure](#infrastructure)
8. [Design Decisions](#design-decisions)

---

## Project Overview

An AI-powered customer support agent backend. The system receives customer messages (currently via WhatsApp through WAHA, extensible to web chat and email), routes them through a RAG (Retrieval-Augmented Generation) pipeline that searches a vector knowledge base, generates AI responses using Gemini via OpenRouter, and logs every action for observability.

**Stack:** Node.js 22 + TypeScript 5.6 + Express 4.21 + Supabase (PostgreSQL + pgvector) + OpenRouter (Gemini)

---

## Project Structure

```
ai-customer-support-agent/
├── .env                          # Environment variables
├── docker-compose.yml            # ai-agent + waha services
├── infra/
│   └── init.sql                  # Full database schema + pgvector function
├── CHANGELOG.md
├── CODEBASE.md
├── supabase/
│   └── migrations/
│       └── 0001_initial_schema.sql   # Prod-safe schema (no DROP TABLE)
├── ai-agent/
│   ├── Dockerfile
│   ├── package.json
│   ├── tsconfig.json
│   ├── scripts/
│   │   └── migrate.ts           # One-shot migration runner
│   └── src/
│       ├── index.ts              # Entry point
│       ├── app.ts                # Express app assembly
│       ├── config.ts             # Env validation (Zod)
│       ├── lib/
│       │   ├── supabase.ts       # Supabase JS client
│       │   ├── openai.ts         # OpenRouter SDK client
│       │   ├── waha.ts           # WAHA HTTP API client
│       │   ├── logger.ts         # Structured JSON logger
│       │   └── db.ts             # Raw pg pool (legacy, for migrations)
│       ├── constants/
│       │   └── index.ts          # Typed DB enum constants + EMBEDDING_DIMENSION
│       ├── types/
│       │   └── index.ts          # All TS interfaces & DTOs
│       ├── repositories/         # Data access layer (Supabase JS)
│       │   ├── customer.repository.ts
│       │   ├── customer-channel.repository.ts
│       │   ├── conversation.repository.ts
│       │   ├── message.repository.ts
│       │   ├── ticket.repository.ts
│       │   ├── knowledge.repository.ts
│       │   └── profile.repository.ts
│       ├── services/             # Business logic
│       │   ├── ai-service.ts
│       │   ├── embedding-service.ts
│       │   ├── rag-service.ts
│       │   ├── knowledge-service.ts
│       │   ├── conversation-service.ts
│       │   ├── ticket-service.ts
│       │   └── memory-service.ts
│       ├── prompts/
│       │   └── support-system.ts
│       ├── routes/               # HTTP handlers
│       │   ├── health.ts
│       │   ├── tickets.ts
│       │   ├── conversations.ts
│       │   └── waha.ts
│       └── middleware/
│           ├── validate.ts       # Zod request validation
│           └── error-handler.ts  # Global error handler
```

---

## Design Philosophy

### Layered Architecture

```
Routes (HTTP concerns)
    │
    ▼
Services (business logic)
    │
    ▼
Repositories (data access via Supabase JS)
    │
    ▼
Supabase REST API → PostgreSQL + pgvector
```

Each layer has one job. Routes don't talk to the database. Repositories don't format HTTP responses. Services orchestrate but don't know about Express.

The reasoning: when you change your database (Supabase → something else), you rewrite repositories only. When you change your AI provider (OpenRouter → local LLM), you rewrite `ai-service.ts` only. When you change your HTTP framework (Express → Fastify), you rewrite routes only.

### Repository Pattern

SQL is not mixed with business logic. Every database query lives in a repository file. Services call repositories, not `supabase.from(...)` directly. This makes services testable without a database (mock the repository) and keeps SQL changes isolated to one file.

### Supabase JS Client Over Raw pg

The app uses `@supabase/supabase-js` instead of `pg.Pool` for all CRUD. This means:
- All queries go through Supabase REST API (port 443 HTTPS)
- We use the `service_role` key (bypasses RLS)
- Vector search is done via `supabase.rpc("match_knowledge_chunks", ...)` calling a PL/pgSQL function

Raw `pg.Pool` is kept only for the migration script where batch SQL execution is needed.

---

## Layer-by-Layer Breakdown

---

### Configuration Layer

#### `config.ts`

Uses Zod to parse and validate environment variables at startup. If any required variable is missing or malformed, the process exits immediately with a clear error message. This fails fast approach means the app never starts in a misconfigured state.

```typescript
// Why Zod over plain process.env:
// 1. Runtime validation — catches missing keys before any request
// 2. Type inference — config object is fully typed
// 3. Default values — PORT defaults to 8000 without extra code
// 4. Coercion — PORT is read as string from env, coerced to number

const envSchema = z.object({
  PORT: z.coerce.number().default(8000),
  DATABASE_URL: z.string().default("..."),
  SUPABASE_URL: z.string().url(),
  SUPABASE_SERVICE_KEY: z.string().min(1),
  OPENROUTER_API_KEY: z.string().min(1),
  // ...
});
```

`SUPABASE_URL` + `SUPABASE_SERVICE_KEY` are required — the app uses the Supabase JS client for all data access. `DATABASE_URL` is used only by the migration script.

Application-defined constants like `EMBEDDING_DIMENSION` (1536) and enum values that mirror database CHECK constraints live in `constants/index.ts`. This keeps magic numbers and string literals out of business logic.

---

### Library Layer

#### `lib/supabase.ts`

```typescript
import { createClient } from "@supabase/supabase-js";
import { config } from "../config";

export const supabase = createClient(config.SUPABASE_URL, config.SUPABASE_SERVICE_KEY);
```

Creates a single Supabase client instance using the service_role key. The `service_role` key bypasses Row Level Security, which is appropriate here because this is a backend service, not a frontend app. Every repository file imports this client.

**Why service_role instead of anon:** The anon key is safe for browsers with RLS enabled. But this is a server-to-server backend — we own the database and want full access. Using the service_role key avoids needing to write RLS policies for every table.

#### `lib/openai.ts`

```typescript
export const openai = new OpenAI({
  baseURL: config.OPENROUTER_BASE_URL, // https://openrouter.ai/api/v1
  apiKey: config.OPENROUTER_API_KEY,
});
```

The OpenAI SDK configured to point at OpenRouter instead of OpenAI's own API. OpenRouter provides a unified API for dozens of models. The SDK is identical to the official OpenAI SDK — the only difference is the `baseURL` and `apiKey`. This means `openai.chat.completions.create()` and `openai.embeddings.create()` work exactly as documented, but route through OpenRouter.

#### `lib/waha.ts`

```typescript
export const wahaClient = {
  async sendText(chatId: string, text: string): Promise<void> {
    const response = await fetch(`${config.WAHA_BASE_URL}/api/sendText`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chatId, text, session: "default" }),
    });
    // ...
  },
};
```

Uses Node 22's built-in `fetch` (no `node-fetch` dependency needed) to call the WAHA REST API. WAHA is a WhatsApp HTTP API that runs as a separate Docker container. The `sendText` function sends a WhatsApp message by calling WAHA's `/api/sendText` endpoint.

**Why not axios/node-fetch:** Node 22 ships with global `fetch`. One less dependency, smaller install, no version conflicts.

#### `lib/logger.ts`

A structured JSON logger with `debug`, `info`, `warn`, `error` levels. Each log entry is a JSON object with `time`, `level`, `msg`, and optional metadata. JSON format means logs can be piped directly into log aggregation tools (Datadog, ELK, CloudWatch) without a parsing step.

```typescript
// Output: {"time":"2026-07-06T09:45:00.000Z","level":"info","msg":"Server started","port":8000}
```

#### `lib/db.ts`

Legacy file kept for the migration script. Creates a `pg.Pool` using `DATABASE_URL`. The app no longer imports this file — all data access goes through `lib/supabase.ts`.

---

### Repository Layer

Each repository wraps Supabase JS queries for one table. All repositories follow the same patterns:

- **Select**: `supabase.from("table").select("*").eq("id", id).maybeSingle()`
- **Insert**: `supabase.from("table").insert(dto).select().single()`
- **Update**: `supabase.from("table").update(data).eq("id", id).select().single()`

#### `customer.repository.ts`

```typescript
// findById — simple PK lookup
async findById(id: string): Promise<Customer | null> {
  const { data, error } = await supabase
    .from("customers")
    .select("*")
    .eq("id", id)
    .maybeSingle(); // returns null instead of throwing on missing
  if (error) throw error;
  return data;
}

// findByChannel — resolves a WhatsApp number/email to a customer
// Uses supabase's ability to query related tables with customers(*)
// This avoids two separate queries
async findByChannel(channel: string, externalId: string): Promise<Customer | null> {
  const { data, error } = await supabase
    .from("customer_channels")
    .select("customer_id, customers(*)")
    .eq("channel", channel)
    .eq("external_id", externalId)
    .maybeSingle();
  // ...
  return typed.customers;
}
```

**Why `maybeSingle()` instead of `single()`:** `single()` throws an error if no row matches. `maybeSingle()` returns `null`. For "find or create" patterns, `null` is easier to check than try/catch on a PGRST116 error.

#### `customer-channel.repository.ts`

```typescript
// findByChannel — checks if a WhatsApp number/email is already linked
async findByChannel(channel: string, externalId: string): Promise<CustomerChannel | null> {
  const { data, error } = await supabase
    .from("customer_channels")
    .select("*")
    .eq("channel", channel)
    .eq("external_id", externalId)
    .maybeSingle();
  // ...
}

// create — links a new channel to a customer
async create(dto: Omit<CustomerChannel, "id" | "created_at">): Promise<CustomerChannel> {
  // dto includes: customer_id, channel, external_id, is_primary
  const { data, error } = await supabase
    .from("customer_channels")
    .insert(dto)
    .select()
    .single();
  // ...
}
```

The `channel` + `external_id` pair has a unique index in the database, so calling `create` twice for the same WhatsApp number returns a unique constraint violation instead of creating duplicates.

#### `conversation.repository.ts`

```typescript
// findOpenByCustomer — finds an existing OPEN conversation for a customer+channel
// This prevents creating a new conversation for every message in the same chat session
async findOpenByCustomer(customerId: string, channel: string): Promise<Conversation | null> {
  const { data, error } = await supabase
    .from("conversations")
    .select("*")
    .eq("customer_id", customerId)
    .eq("channel", channel)
    .eq("status", "OPEN")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  // ...
}
```

**Why order + limit + maybeSingle instead of a simpler query:** Multiple OPEN conversations could theoretically exist for the same customer. This returns the most recent one.

#### `message.repository.ts`

```typescript
// findByConversationId — returns all messages in order
async findByConversationId(conversationId: string): Promise<Message[]> {
  const { data, error } = await supabase
    .from("messages")
    .select("*")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true });
  // ...
}

// create — stores a message with sender_type, content, and optional AI metadata
async create(conversationId: string, dto: CreateMessageDto): Promise<Message> {
  const { data, error } = await supabase
    .from("messages")
    .insert({ conversation_id: conversationId, ...dto })
    .select()
    .single();
  // ...
}
```

The `CreateMessageDto` includes optional `model`, `tokens_prompt`, `tokens_completion`, and `latency_ms` fields. These are populated when the AI generates a response, giving us per-message cost and performance data.

#### `ticket.repository.ts`

```typescript
// update — handles status changes and records resolved_at automatically
async update(id: string, dto: UpdateTicketDto): Promise<Ticket | null> {
  const updateData: Record<string, unknown> = { ...dto };
  if (dto.status === "RESOLVED" || dto.status === "CLOSED") {
    updateData.resolved_at = new Date().toISOString();
  }
  const { data, error } = await supabase
    .from("tickets")
    .update(updateData)
    .eq("id", id)
    .select()
    .single();
  // ...
}
```

**Why auto-set `resolved_at`:** This eliminates a common bug where support agents resolve a ticket but forget to record when. The database handles it transparently.

#### `knowledge.repository.ts`

```typescript
// matchChunks — the heart of RAG vector search
// Calls the PostgreSQL function we defined in init.sql via supabase.rpc()
async matchChunks(
  embedding: number[],
  matchThreshold = 0.75,
  matchCount = 5,
): Promise<MatchResult[]> {
  const { data, error } = await supabase.rpc("match_knowledge_chunks", {
    query_embedding: embedding,
    match_threshold: matchThreshold,
    match_count: matchCount,
  });
  // ...
}
```

**Why `rpc()` instead of `select()`:** The Supabase JS client doesn't support PostgreSQL operators like `<=>` (cosine distance) in its query builder. The `rpc()` method lets us call any PostgreSQL function, keeping vector search logic in the database where it belongs.

#### `profile.repository.ts`

Straightforward CRUD on `agent_profiles`, which references `auth.users(id)`. In production, this would be paired with a Supabase Auth trigger: when a user signs up via the admin dashboard, a corresponding `agent_profiles` row is created automatically.

---

### Service Layer

#### `ai-service.ts`

```typescript
const config.CHAT_MODEL = "google/gemini-2.0-flash-001";

export const aiService = {
  async chat(messages: ChatMessage[]): Promise<string> {
    const response = await openai.chat.completions.create({
      model: config.CHAT_MODEL,
      messages: messages as any,
    });
    return response.choices[0]?.message?.content || "";
  },
};
```

The thinnest possible wrapper around the OpenAI SDK. It takes an array of `ChatMessage` objects (with `role` and `content`) and returns the model's response text. The model name is configurable via `CHAT_MODEL` env variable — changing from Gemini to GPT-4o is a one-line config change.

**Why the `as any` cast:** The OpenAI SDK's type for messages includes additional fields beyond `role` and `content`. Our `ChatMessage` type is intentionally simpler. The cast is harmless.

#### `embedding-service.ts`

```typescript
export const embeddingService = {
  async generate(text: string): Promise<number[]> {
    const response = await openai.embeddings.create({
      model: config.EMBEDDING_MODEL, // "text-embedding-3-small" → 1536 dimensions
      input: text,
    });
    return response.data[0]?.embedding || [];
  },
};
```

Uses OpenAI's embedding model (via OpenRouter) to convert text into a 1536-dimensional vector. These vectors are stored in `knowledge_chunks.embedding` and searched via cosine distance in the `match_knowledge_chunks` function.

**Why 1536 dimensions:** `text-embedding-3-small` produces 1536-dimensional vectors. This is exposed as `EMBEDDING_DIMENSION` in `constants/index.ts` — if you change the embedding model, update one constant and the vector column dimension in the schema.

#### `knowledge-service.ts`

```typescript
export const knowledgeService = {
  // Creates a document with a single chunk (simple case)
  async create(dto: CreateKnowledgeDocumentDto) {
    const doc = await knowledgeRepository.createDocument(dto);
    const embedding = await embeddingService.generate(dto.title);
    await knowledgeRepository.createChunk({
      document_id: doc.id,
      chunk_number: 0,
      content: dto.title,
      embedding,
    });
    return doc;
  },

  // Creates a document with multiple chunks (full RAG)
  async createWithChunks(title: string, chunks: string[]) {
    const doc = await knowledgeRepository.createDocument({ title });
    for (let i = 0; i < chunks.length; i++) {
      const embedding = await embeddingService.generate(chunks[i]);
      await knowledgeRepository.createChunk({
        document_id: doc.id,
        chunk_number: i,
        content: chunks[i],
        embedding,
      });
    }
    return doc;
  },

  // Search: embed query → match chunks → return results
  async search(query: string, limit = 5): Promise<MatchResult[]> {
    const embedding = await embeddingService.generate(query);
    return knowledgeRepository.matchChunks(embedding, 0.75, limit);
  },
};
```

Two creation paths: `create()` for simple one-shot entries (a single FAQ item, for example), and `createWithChunks()` for documents that need splitting into multiple chunks (a PDF with multiple sections). The search method chains embedding generation with vector similarity search.

**Why split into two methods:** The simple `create` is convenient for API users adding one FAQ at a time. The `createWithChunks` method documents the intended pattern for production document ingestion. Both work, but they serve different use cases.

#### `rag-service.ts`

```typescript
export const ragService = {
  async processUserMessage(conversationId: string, message: string): Promise<string> {
    // 1. Search knowledge base for relevant chunks
    const searchResults = await knowledgeService.search(message, 5);

    // 2. Build system prompt with retrieved context
    const context = searchResults.map((r) => r.content).join("\n\n");
    const systemPrompt = buildSystemPrompt(context || "No relevant documentation found.");

    // 3. Get conversation history from in-memory store
    const history = memoryService.getHistory(conversationId);

    // 4. Build full message list: system + history + current
    const messages = [
      { role: "system" as const, content: systemPrompt },
      ...history,
      { role: "user" as const, content: message },
    ];

    // 5. Call AI and measure latency
    const start = Date.now();
    const aiReply = await aiService.chat(messages);
    const latencyMs = Date.now() - start;

    // 6. Persist both messages
    await messageRepository.create(conversationId, { sender_type: "customer", content: message });
    await messageRepository.create(conversationId, { sender_type: "assistant", content: aiReply });

    // 7. Log to agent_logs for observability
    await supabase.from("agent_logs").insert({
      conversation_id: conversationId,
      action: "rag_reply",
      status: "SUCCESS",
      latency_ms: latencyMs,
      metadata: { message_length: message.length, chunks_used: searchResults.length },
    });

    // 8. Update in-memory conversation history
    memoryService.add(conversationId, { role: "user", content: message });
    memoryService.add(conversationId, { role: "assistant", content: aiReply });

    return aiReply;
  },
};
```

This is the orchestration core of the application. Every user message goes through this pipeline:
1. **Retrieve** — search embeddings for relevant knowledge
2. **Augment** — inject knowledge + history into the prompt
3. **Generate** — call Gemini via OpenRouter
4. **Persist** — save both user message and AI reply
5. **Observe** — log tokens, latency, chunk count
6. **Remember** — update conversation memory

**Why save messages inside rag-service instead of in the route:** The RAG service is the only path that generates AI replies. If the message saving were in the route, every route that triggers AI replies would need to duplicate the save logic. Housing it here guarantees every AI reply is logged.

**Why both database persistence AND in-memory memory:** The database is the source of truth — if the server restarts, messages are preserved. The in-memory store (`memoryService`) is for the LLM context window — it keeps the last N exchanges in a fast Map for immediate prompt construction. Loading from the database on every message would be slower.

#### `memory-service.ts`

```typescript
const MAX_HISTORY = 10;
const store = new Map<string, ChatMessage[]>();
```

An in-memory conversation history store. Each conversation gets a sliding window of the last 10 messages. The Map is keyed by `conversationId`.

**Why 10:** Most LLM context windows can handle much more, but for customer support, the immediate context (last 3-4 exchanges) is the most relevant. 10 provides enough context without inflating token count unnecessarily.

**Why in-memory instead of database-backed:** Speed. Loading the last 10 messages from supabase-js adds ~50-100ms per request. In-memory is sub-millisecond. The trade-off is that memory resets on server restart — acceptable for a development/demo system.

#### `conversation-service.ts` and `ticket-service.ts`

These are thin wrappers around repositories that add business logic like "throw 404 if not found" or "validate the conversation exists before creating a ticket." They exist to keep this logic out of the routes.

---

### Prompt Layer

#### `prompts/support-system.ts`

```typescript
export function buildSystemPrompt(knowledgeContext: string): string {
  return `You are an AI customer support agent. You help customers with their questions.

Use the following knowledge base to answer the customer's question. If the answer is not
in the knowledge base, politely say you don't know and offer to escalate to a human agent.

Knowledge Base:
${knowledgeContext}

Keep your responses concise, helpful, and professional.`;
}
```

A function that returns a system prompt dynamically populated with retrieved knowledge. Keeping prompts in a dedicated directory separates prompt engineering from code logic.

**Why a function instead of a constant:** The knowledge context changes per query. A function makes it explicit that the system prompt is assembled at request time, not compile time.

---

### Route Layer

Routes handle HTTP concerns only: parse request parameters, call services, format responses.

#### `routes/health.ts`

```typescript
router.get("/health", async (_req: Request, res: Response) => {
  try {
    const { error } = await supabase.from("customers").select("id").limit(1);
    if (error) throw error;
    res.json({ status: "ok", database: "connected" });
  } catch {
    res.status(503).json({ status: "error", database: "disconnected" });
  }
});
```

Returns 200 if Supabase is reachable, 503 otherwise. The `limit(1)` query is minimal — it proves the connection works without loading any real data.

#### `routes/tickets.ts`

CRUD for tickets. Key difference from Phase 1: creating a ticket now requires a `conversation_id` (UUID) instead of `customer_name`/`email`/`subject`. Tickets are no longer created by customers directly — they're created by agents or auto-created from conversations.

#### `routes/conversations.ts`

```typescript
// GET /conversations/:id/messages — returns all messages in conversation order
router.get("/conversations/:id/messages", async (req, res, next) => {
  const messages = await conversationService.getMessages(req.params.id as string);
  res.json(messages);
});

// POST /conversations/:id/messages — adds a customer message and triggers AI reply
router.post("/conversations/:id/messages", validate(createMessageSchema), async (req, res, next) => {
  const { sender_type, content } = req.body;
  if (sender_type !== "customer") {
    return res.status(400).json({ error: "Only customer messages can trigger AI replies" });
  }
  const aiReply = await ragService.processUserMessage(id, content);
  res.status(201).json({
    userMessage: { sender_type: "customer", content },
    aiMessage: { sender_type: "assistant", content: aiReply },
  });
});

// GET /conversations/:id/ticket — returns the ticket associated with this conversation
router.get("/conversations/:id/ticket", async (req, res, next) => {
  const ticket = await conversationService.getTicket(id);
  if (!ticket) return res.status(404).json({ error: "No ticket found for this conversation" });
  res.json(ticket);
});
```

**Why reject non-customer sender_types:** The AI is triggered by customer messages. If an agent or system message is posted, there's nothing to generate a reply for. This prevents accidental AI invocations. The route could be extended later to support agent-initiated AI replies.

#### `routes/waha.ts`

```typescript
router.post("/webhooks/waha", async (req: Request, res: Response) => {
  // 1. Validate payload
  const { payload } = req.body;

  // 2. Find or create customer by WhatsApp ID
  let customer = await customerRepository.findByChannel("whatsapp", whatsappId);
  if (!customer) {
    customer = await customerRepository.create({ display_name: senderName });
    await customerChannelRepository.create({
      customer_id: customer.id,
      channel: "whatsapp",
      external_id: whatsappId,
      is_primary: true,
    });
  }

  // 3. Find or create OPEN conversation
  let conversation = await conversationRepository.findOpenByCustomer(customer.id, "whatsapp");
  if (!conversation) {
    conversation = await conversationRepository.create({ customer_id: customer.id, channel: "whatsapp" });
  }

  // 4. Run RAG pipeline
  const aiReply = await ragService.processUserMessage(conversation.id, messageBody);

  // 5. Send reply back via WAHA
  const cleanNumber = whatsappId.replace(/[^0-9]/g, "");
  await wahaClient.sendText(cleanNumber, aiReply);

  res.json({ status: "ok", conversationId: conversation.id });
});
```

The WAHA webhook is the primary entry point for customer messages. It implements the full "find or create" chain: customer → channel → conversation → process → reply.

**Why strip non-numeric characters from the WhatsApp ID:** WAHA's `sendText` endpoint expects a phone number, not a WhatsApp ID with `@c.us` suffix. The regex removes everything except digits.

---

### Middleware Layer

#### `middleware/validate.ts`

```typescript
export function validate(schema: ZodSchema) {
  return (req: Request, res: Response, next: NextFunction) => {
    try {
      req.body = schema.parse(req.body); // Parse + type cast
      next();
    } catch (err) {
      if (err instanceof ZodError) {
        res.status(400).json({
          error: "Validation failed",
          details: err.errors.map((e) => ({
            field: e.path.join("."),
            message: e.message,
          })),
        });
        return;
      }
      next(err);
    }
  };
}
```

A factory function that returns Express middleware from a Zod schema. `schema.parse(req.body)` does two things at once: validates the request and replaces `req.body` with the typed, parsed data. This means downstream handlers always work with clean, validated data.

**Why a factory instead of a generic middleware:** Different routes need different schemas. A factory lets each route specify its own validation rules while keeping the validation logic in one place.

#### `middleware/error-handler.ts`

```typescript
export class AppError extends Error {
  constructor(public statusCode: number, message: string) {
    super(message);
  }
}

export function errorHandler(err: Error, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({ error: err.message });
    return;
  }
  logger.error("Unhandled error", { error: err.message, stack: err.stack });
  res.status(500).json({ error: "Internal server error" });
}
```

Two-tier error handling: known errors (AppError) return the appropriate HTTP status code and message; unknown errors return 500 and get logged with full stack trace. This prevents internal details from leaking in error responses.

**Why not use a library:** Express error handler middleware is ~15 lines of code. Adding a library like `http-errors` for such a simple pattern adds dependency overhead without benefit.

---

## Database Schema

### Entity Relationship

```
auth.users
    │
    ▼
agent_profiles ──── assigns ────┐
                                │
customers ──── customer_channels ▼
    │                       (whatsapp/email/web)
    │
    ▼
conversations ──── messages
    │                  │
    │                  ▼
    │              agent_logs
    │
    ├── tickets (optional, assigned to agent_profiles)
    ├── feedback
    └── conversation_summaries

knowledge_documents ──── knowledge_chunks (embeddings via pgvector)
```

### `match_knowledge_chunks` Function

```sql
CREATE OR REPLACE FUNCTION match_knowledge_chunks(
    query_embedding vector(1536),
    match_threshold float DEFAULT 0.75,
    match_count int DEFAULT 5
)
RETURNS TABLE(id UUID, document_id UUID, chunk_number INTEGER,
              content TEXT, similarity FLOAT, metadata JSONB)
LANGUAGE plpgsql AS $$
BEGIN
    RETURN QUERY
    SELECT kc.id, kc.document_id, kc.chunk_number, kc.content,
           1 - (kc.embedding <=> query_embedding) AS similarity,
           kc.metadata
    FROM knowledge_chunks kc
    WHERE kc.embedding IS NOT NULL
      AND 1 - (kc.embedding <=> query_embedding) > match_threshold
    ORDER BY kc.embedding <=> query_embedding
    LIMIT match_count;
END;
$$;
```

**Why a PostgreSQL function instead of application-level filtering:**
1. **Performance** — pgvector's `<=>` operator is optimized C code, much faster than pulling all embeddings into Node and computing cosine similarity.
2. **Network efficiency** — only matching rows are returned, not the entire knowledge base.
3. **Threshold + limit** — the threshold prevents low-relevance matches; the limit caps the response size.

The `<=>` operator computes cosine distance (0 = identical, 2 = opposite). `1 - distance` converts to similarity (1 = identical, 0 = unrelated).

---

## Data Flow

### WhatsApp Customer Flow

```
1. Customer sends WhatsApp message
              │
              ▼
2. WAHA receives message, calls POST /webhooks/waha
              │
              ▼
3. Find customer by WhatsApp ID
   └─ Not found → Create customer + channel
              │
              ▼
4. Find OPEN conversation for customer
   └─ Not found → Create new conversation
              │
              ▼
5. ragService.processUserMessage()
   ├─ Embed query → search knowledge_chunks via rpc()
   ├─ Build system prompt with retrieved context
   ├─ Get conversation history from memory
   ├─ Call Gemini via OpenRouter
   ├─ Save customer + assistant messages to DB
   ├─ Log to agent_logs (latency, chunks used)
   └─ Update in-memory history
              │
              ▼
6. Send AI reply via WAHA API
```

### API Customer Flow (via POST /conversations/:id/messages)

```
1. POST /conversations/:id/messages { sender_type: "customer", content: "..." }
              │
              ▼
2. Validate body (Zod: sender_type must be customer)
              │
              ▼
3. Same ragService.processUserMessage() pipeline as WhatsApp
              │
              ▼
4. Return { userMessage, aiMessage }
```

### Ticket Creation Flow

```
1. POST /tickets { conversation_id, priority, category }
              │
              ▼
2. Validate body (Zod: conversation_id is UUID)
              │
              ▼
3. Verify conversation exists
              │
              ▼
4. Insert into tickets table
              │
              ▼
5. Return created ticket
```

---

## Infrastructure

### docker-compose.yml

```yaml
services:
  ai-agent:
    build: ./ai-agent
    ports: ["8000:8000"]
    env_file: [.env]
    volumes: [./ai-agent/src:/app/src, ./ai-agent/package.json:/app/package.json]

  waha:
    image: devlike/whatsapp-http-api:latest
    ports: ["3000:3000"]
    environment:
      WHATSAPP_HOOK_URL: http://ai-agent:8000/webhooks/waha
    volumes: [waha_data:/app/sessions]
```

Two services: the application and WAHA. No PostgreSQL container — the database is fully managed by Supabase.

The `ai-agent` service mounts `./ai-agent/src` as a volume, enabling hot-reload via `tsx watch` during development. The `waha` service persists WhatsApp sessions to a named volume so re-authentication isn't needed after restarts.

---

## Design Decisions

### Why UUIDs instead of SERIAL for primary keys?

The old schema used `SERIAL` (auto-incrementing integers). The new schema uses `UUID` with `gen_random_uuid()`. 

**Reason:** UUIDs are generated client-side or by the database without coordination. In a distributed system (which this will be if WAHA runs separately from the API), you can't have two services generating conflicting auto-increment IDs. UUIDs also don't leak information (a competitor can't tell how many customers you have by looking at IDs).

### Why HNSW instead of IVFFlat for vector search?

The `knowledge_chunks` table uses an **HNSW (Hierarchical Navigable Small World)** index on the embedding column:

```sql
CREATE INDEX idx_knowledge_chunks_embedding
    ON knowledge_chunks
    USING hnsw (embedding vector_cosine_ops);
```

**Reason:** HNSW requires no training step (unlike IVFFlat which needs a `CREATE INDEX` with a `lists` parameter and a `REINDEX` after data changes). HNSW delivers faster query times at the cost of slightly larger index size. It's supported in pgvector 0.5+ and is the recommended default for most use cases.

### Why wait for the AI response before returning from the webhook?

The WAHA webhook runs synchronously: receive message → generate reply → send reply → respond 200 to WAHA.

**Reason:** WhatsApp expects near-real-time replies. If you acknowledge the webhook (200) but send the message 5 seconds later, the user sees a delay. For the synchronous approach, total latency is ~1-3 seconds (embedding + search + LLM generation + WAHA send), which is acceptable.

For high-throughput production, switch to an async pattern: webhook → enqueue job → respond 200 → worker processes job → send reply.

### Why the service layer exists even when it just wraps one repository call

Some services like `ticket-service.ts` are thin wrappers around repositories.

**Reason:** Consistency. Every route calls a service, not a repository. When business logic inevitably grows (validate the conversation exists before creating a ticket, check the agent is authorized to update a ticket), it goes into the service without changing the route or repository. This prevents the "one-line service" problem from being an excuse to bypass the layering.

### Why unique indexes for document deduplication and chunk ordering?

```sql
CREATE UNIQUE INDEX idx_documents_checksum ON knowledge_documents(checksum) WHERE checksum IS NOT NULL;
CREATE UNIQUE INDEX idx_chunks_document_chunk ON knowledge_chunks(document_id, chunk_number);
```

**Reason:** The checksum index prevents re-ingesting the same document. The chunk index guarantees ordering within a document (no duplicate chunk 2s). Both are partial or composite unique indexes rather than `UNIQUE` constraints — they support `IF NOT EXISTS` and can be created/dropped without altering the table definition.

### Why constrain `agent_logs.status` with a CHECK?

```sql
status TEXT NOT NULL DEFAULT 'SUCCESS'
    CHECK (status IN ('SUCCESS', 'ERROR', 'RETRY', 'TIMEOUT'))
```

**Reason:** Free-text status fields make log analysis unreliable. Constraining to four known values means dashboards, alerts, and queries over `agent_logs` always work with consistent data. The `AGENT_LOG_STATUS` constant in `constants/index.ts` mirrors this constraint in TypeScript.

### Why `@supabase/supabase-js` instead of keeping `pg.Pool`?

**Reason:** Supabase ecosystem integration. Using the official client means:
- Future RLS policies work transparently
- Real-time subscriptions are available without a second connection
- Supabase Auth token management is built in
- The client handles connection pooling, retries, and error formatting

The trade-off is ~5-20ms latency overhead per query due to HTTP instead of direct database wire protocol. For a customer support API where the AI generation already takes 1-3 seconds, this overhead is negligible.
