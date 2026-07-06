# Project Phases

## Phase 1 — Initial Prototype

_A working Express + TypeScript CRUD backend with local PostgreSQL._

### What existed

- Express app with two route files (`tickets.ts`, `conversations.ts`)
- Raw `pg.Pool` for database access
- Flat schema: two tables (`tickets`, `conversations`)
- OpenAI/OpenRouter client initialized but never called
- Docker Compose with `ai-agent` + `postgres:16` services

### Schema

```sql
tickets (
    id SERIAL PRIMARY KEY,
    customer_name VARCHAR(255),
    email VARCHAR(255),
    subject TEXT,
    description TEXT,
    status VARCHAR(50) DEFAULT 'open',
    created_at TIMESTAMP,
    updated_at TIMESTAMP
)

conversations (
    id SERIAL PRIMARY KEY,
    ticket_id INTEGER REFERENCES tickets(id),
    role VARCHAR(50),   -- user | assistant | system
    message TEXT,
    created_at TIMESTAMP
)
```

### Limitations

- No customer identity model — `customer_name` and `email` stored directly on tickets
- No multi-channel support — WhatsApp, email, web chat all require different schemas
- No AI logic wired — the OpenAI client was initialized but unused
- No auth — routes wide open
- SERIAL IDs — info leakage, hard to generate client-side

---

## Phase 2 — Database Schema Rewrite

_Replaced the flat schema with a normalized 11-table domain model on Supabase with pgvector._

### What changed

| Old | New |
|-----|-----|
| `tickets` (flat: customer_name, email) | `tickets` (references conversations, assigned to agents) |
| `conversations` (was a messages table) | `conversations` (real conversation, FK to customers) |
| — | `customers` + `customer_channels` (multi-channel identity) |
| — | `messages`, `agent_logs`, `feedback`, `conversation_summaries` |
| — | `knowledge_documents` + `knowledge_chunks` with `vector(1536)` |
| — | `agent_profiles` (extends `auth.users`) |
| `pg.Pool` (local PostgreSQL) | `@supabase/supabase-js` (Supabase REST API) |
| SERIAL primary keys | UUID primary keys with `gen_random_uuid()` |

### 11 Tables

```
customers → customer_channels (whatsapp, email, webchat)
    ↓
conversations → messages → agent_logs
    ├── tickets (assigned to agent_profiles → auth.users)
    ├── feedback
    └── conversation_summaries

knowledge_documents → knowledge_chunks (vector(1536) + HNSW index)
```

### Key design decisions

**CHECK constraints over enum types** — Enum types are immutable in PostgreSQL; adding a value requires a DDL transaction lock. CHECK constraints are trivially updated with DROP/CREATE. The TypeScript constants in `constants/index.ts` mirror these constraints.

**HNSW index over IVFFlat** — HNSW requires no training step, delivers faster queries, and is available in pgvector 0.5+. The trade-off is slightly larger index size.

**`updated_at` triggers** — Every table with `updated_at` has a database trigger (`CREATE TRIGGER set_updated_at BEFORE UPDATE`) that sets it automatically, ensuring consistency even when data is modified outside the application.

**UNIQUE indexes for integrity** — `idx_documents_checksum` (partial, non-null checksums) prevents duplicate document ingestion. `idx_chunks_document_chunk` guarantees chunk ordering per document.

**Two schema files** — `infra/init.sql` (dev: with DROP TABLE for reset) and `supabase/migrations/0001_initial_schema.sql` (prod: no DROP TABLE).

### Migration runner

```typescript
// scripts/migrate.ts — reads DATABASE_URL from .env, connects to Supabase pooler, runs init.sql
import { Pool } from "pg";
import { readFileSync } from "fs";
import { resolve } from "path";

async function migrate() {
  const sql = readFileSync(resolve(__dirname, "../../infra/init.sql"), "utf-8");
  const url = process.env.DATABASE_URL;
  if (!url) { console.error("DATABASE_URL is required"); process.exit(1); }
  const pool = new Pool({ connectionString: url, connectionTimeoutMillis: 10000 });
  try {
    await pool.query(sql);
    console.log("Migration succeeded!");
  } catch (err) {
    console.error("Migration failed:", (err as Error).message);
    process.exit(1);
  } finally {
    await pool.end();
  }
}
migrate();
```

---

## Phase 3 — Repository Layer

_Extracted all SQL from services into dedicated repository files using `@supabase/supabase-js`._

### Architecture change

```
Before:  Route → Service → SQL (raw queries in services)
After:   Route → Service → Repository → Supabase JS Client → Database
```

### Files created

```
repositories/
├── customer.repository.ts
├── customer-channel.repository.ts
├── conversation.repository.ts
├── message.repository.ts
├── ticket.repository.ts
├── knowledge.repository.ts
└── profile.repository.ts
```

### Pattern (every repository follows this)

```typescript
// Example: ticket.repository.ts
import { supabase } from "../lib/supabase";

export const ticketRepository = {
  async findById(id: string): Promise<Ticket | null> {
    const { data, error } = await supabase
      .from("tickets")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    if (error) throw error;
    return data;
  },

  async create(dto: CreateTicketDto): Promise<Ticket> {
    const { data, error } = await supabase
      .from("tickets")
      .insert(dto)
      .select()
      .single();
    if (error) throw error;
    return data;
  },
};
```

**Key details:**
- Uses `maybeSingle()` instead of `single()` for find queries — returns `null` on miss instead of throwing
- Uses `service_role` key (bypasses RLS, appropriate for server-to-server backend)
- Every method throws on database error; services decide whether to 404 or 500
- `ticket.repository.ts` auto-sets `resolved_at` when status changes to RESOLVED or CLOSED

---

## Phase 4 — Service Layer + RAG Pipeline

_Built the full RAG pipeline: embed query → vector search → build prompt → LLM → log._

### Files created

```
services/
├── ai-service.ts          # Thin wrapper around OpenRouter chat completions
├── embedding-service.ts   # Text → 1536-dim vector via text-embedding-3-small
├── rag-service.ts         # Orchestrates the full RAG pipeline
├── memory-service.ts      # In-memory conversation history (last 10 exchanges)
├── knowledge-service.ts   # Document ingestion + search
├── conversation-service.ts # Thin wrapper around repos
└── ticket-service.ts      # Thin wrapper around repos

prompts/
└── support-system.ts      # System prompt template
```

### RAG pipeline flow

```typescript
// rag-service.ts — core orchestration
async processUserMessage(conversationId: string, message: string): Promise<string> {
  // 1. Search knowledge base
  const searchResults = await knowledgeService.search(message, 5);

  // 2. Build system prompt with retrieved context
  const context = searchResults.map(r => r.content).join("\n\n");
  const systemPrompt = buildSystemPrompt(context);

  // 3. Get conversation history
  const history = memoryService.getHistory(conversationId);

  // 4. Call AI
  const messages = [
    { role: "system", content: systemPrompt },
    ...history,
    { role: "user", content: message },
  ];
  const start = Date.now();
  const aiReply = await aiService.chat(messages);
  const latencyMs = Date.now() - start;

  // 5. Persist messages
  await messageRepository.create(conversationId, { sender_type: "customer", content: message });
  await messageRepository.create(conversationId, { sender_type: "assistant", content: aiReply });

  // 6. Log observability
  await supabase.from("agent_logs").insert({
    conversation_id: conversationId,
    action: "rag_reply",
    status: "SUCCESS",
    latency_ms: latencyMs,
    metadata: { message_length: message.length, chunks_used: searchResults.length },
  });

  // 7. Update memory
  memoryService.add(conversationId, { role: "user", content: message });
  memoryService.add(conversationId, { role: "assistant", content: aiReply });

  return aiReply;
}
```

### AI service

```typescript
// ai-service.ts — swaps models by changing one env var
export const aiService = {
  async chat(messages: ChatMessage[]): Promise<string> {
    const response = await openai.chat.completions.create({
      model: config.CHAT_MODEL, // "google/gemini-2.0-flash-001"
      messages: messages as any,
    });
    return response.choices[0]?.message?.content || "";
  },
};
```

### Embedding service

```typescript
// embedding-service.ts — 1536 dimensions, configurable model
export const embeddingService = {
  async generate(text: string): Promise<number[]> {
    const response = await openai.embeddings.create({
      model: config.EMBEDDING_MODEL, // "text-embedding-3-small"
      input: text,
    });
    return response.data[0]?.embedding || [];
  },
};
```

### Constants file

```typescript
// constants/index.ts — typed constants mirroring DB CHECK constraints
export const EMBEDDING_DIMENSION = 1536;
export const CONVERSATION_STATUS = { OPEN: "OPEN", WAITING: "WAITING", ESCALATED: "ESCALATED", CLOSED: "CLOSED" } as const;
export const TICKET_STATUS = { OPEN: "OPEN", IN_PROGRESS: "IN_PROGRESS", RESOLVED: "RESOLVED", CLOSED: "CLOSED" } as const;
export const TICKET_PRIORITY = { LOW: "LOW", MEDIUM: "MEDIUM", HIGH: "HIGH", URGENT: "URGENT" } as const;
export const SENDER_TYPE = { CUSTOMER: "customer", ASSISTANT: "assistant", AGENT: "agent", SYSTEM: "system" } as const;
export const CHANNEL = { WHATSAPP: "whatsapp", EMAIL: "email", WEBCHAT: "webchat" } as const;
export const AGENT_ROLE = { AGENT: "agent", ADMIN: "admin", SUPERADMIN: "superadmin" } as const;
export const AGENT_LOG_STATUS = { SUCCESS: "SUCCESS", ERROR: "ERROR", RETRY: "RETRY", TIMEOUT: "TIMEOUT" } as const;
```

---

## Phase 5 — WhatsApp Integration

_Wired WAHA (WhatsApp HTTP API) as the primary customer entry point._

### What was built

- `lib/waha.ts` — HTTP client for WAHA REST API
- `routes/waha.ts` — Webhook endpoint: `POST /webhooks/waha`
- Docker Compose updated — added `waha: devlike/whatsapp-http-api` service

### Webhook flow

```typescript
router.post("/webhooks/waha", async (req, res) => {
  // 1. Extract WhatsApp message
  const { payload } = req.body;

  // 2. Find or create customer
  let customer = await customerRepository.findByChannel("whatsapp", whatsappId);
  if (!customer) {
    customer = await customerRepository.create({ display_name: senderName });
    await customerChannelRepository.create({
      customer_id: customer.id, channel: "whatsapp",
      external_id: whatsappId, is_primary: true, verified: true,
    });
  }

  // 3. Find or create OPEN conversation
  let conversation = await conversationRepository.findOpenByCustomer(customer.id, "whatsapp");
  if (!conversation) {
    conversation = await conversationRepository.create({ customer_id: customer.id, channel: "whatsapp" });
  }

  // 4. Run RAG pipeline
  const aiReply = await ragService.processUserMessage(conversation.id, messageBody);

  // 5. Send reply via WAHA
  await wahaClient.sendText(cleanNumber, aiReply);

  res.json({ status: "ok", conversationId: conversation.id });
});
```

### Docker Compose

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

---

## Phase 6 — Auth Middleware

_Added JWT-based authentication using Supabase Auth for agent-protected routes._

### What was built

- `middleware/auth.ts` — JWT verification middleware
- `routes/auth.ts` — Auth routes (signup, login, logout, me)
- `types/express.d.ts` — Express Request type augmentation for `req.agent`

### Auth middleware

```typescript
// middleware/auth.ts — verifies Bearer JWT, fetches agent profile, attaches to req.agent
export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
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
```

### Auth routes

```typescript
// routes/auth.ts
POST /auth/signup   → Email + password + display_name → Creates Auth user + agent_profile
POST /auth/login    → Email + password → Returns JWT access_token + refresh_token
POST /auth/logout   → (protected) Clears session
GET  /auth/me       → (protected) Returns current agent profile
```

**Signup flow:**
1. Receives `{ email, password, display_name }`
2. Calls `supabase.auth.signUp()` → creates Supabase Auth user
3. Creates `agent_profiles` row with the user ID and role `agent`
4. Returns user + profile

**Login flow:**
1. Receives `{ email, password }`
2. Calls `supabase.auth.signInWithPassword()` → validates credentials
3. Returns `{ user, session: { access_token, refresh_token, expires_at } }`
4. Client stores the access_token in localStorage/secure storage

### Route protection strategy

```typescript
// app.ts — public routes first, then auth middleware, then protected routes
app.use(healthRouter);     // Public
app.use(authRouter);       // Public (login/signup must be accessible)
app.use(wahaRouter);       // Public (WhatsApp webhook)

app.use(requireAuth);      // Everything after this requires auth
app.use(ticketsRouter);    // Protected
app.use(conversationsRouter); // Protected
```

### Protected endpoints (require valid Bearer JWT)

| Method | Path |
|--------|------|
| GET    | `/tickets` |
| GET    | `/tickets/:id` |
| POST   | `/tickets` |
| PATCH  | `/tickets/:id` |
| GET    | `/conversations/:id/messages` |
| POST   | `/conversations/:id/messages` |
| GET    | `/conversations/:id/ticket` |
| POST   | `/auth/logout` |
| GET    | `/auth/me` |

### Public endpoints (no auth required)

| Method | Path |
|--------|------|
| GET    | `/health` |
| POST   | `/auth/signup` |
| POST   | `/auth/login` |
| POST   | `/webhooks/waha` |

### Type augmentation

```typescript
// types/express.d.ts — allows req.agent in any route after requireAuth middleware
declare global {
  namespace Express {
    interface Request {
      agent?: AgentProfile;
    }
  }
}
```

---

## Complete File Structure

```
ai-customer-support-agent/
├── .env
├── docker-compose.yml            # ai-agent + waha
├── CHANGELOG.md
├── CODEBASE.md                   # Full codebase walkthrough
├── PHASES.md                     # ← This file
├── README.md                     # Project overview
├── infra/
│   └── init.sql                  # Schema v1 (dev: with DROP TABLE)
├── supabase/
│   └── migrations/
│       └── 0001_initial_schema.sql  # Schema v1 (prod: no DROP TABLE)
├── docs/
│   └── migration/MIGRATION.md    # Phase 1→2 migration guide
└── ai-agent/
    ├── Dockerfile
    ├── package.json
    ├── tsconfig.json
    ├── scripts/
    │   └── migrate.ts            # Migration runner
    └── src/
        ├── index.ts              # Entry point
        ├── app.ts                # Express app assembly
        ├── config.ts             # Zod env validation
        ├── constants/
        │   └── index.ts          # Typed DB enum constants
        ├── types/
        │   ├── index.ts          # TS interfaces & DTOs
        │   └── express.d.ts      # Express Request augmentation
        ├── lib/
        │   ├── supabase.ts       # Supabase JS client (service_role)
        │   ├── openai.ts         # OpenRouter SDK client
        │   ├── waha.ts           # WAHA HTTP API client
        │   ├── logger.ts         # Structured JSON logger
        │   └── db.ts             # Raw pg pool (legacy, migrations only)
        ├── repositories/
        │   ├── customer.repository.ts
        │   ├── customer-channel.repository.ts
        │   ├── conversation.repository.ts
        │   ├── message.repository.ts
        │   ├── ticket.repository.ts
        │   ├── knowledge.repository.ts
        │   └── profile.repository.ts
        ├── services/
        │   ├── ai-service.ts
        │   ├── embedding-service.ts
        │   ├── rag-service.ts
        │   ├── knowledge-service.ts
        │   ├── memory-service.ts
        │   ├── conversation-service.ts
        │   └── ticket-service.ts
        ├── prompts/
        │   └── support-system.ts
        ├── routes/
        │   ├── health.ts
        │   ├── auth.ts
        │   ├── tickets.ts
        │   ├── conversations.ts
        │   └── waha.ts
        └── middleware/
            ├── validate.ts
            ├── error-handler.ts
            └── auth.ts
```

## Next Up: Phase 7 — Production Polish

Planned enhancements:

- **Feedback endpoint** — POST/GET `/feedback` for CSAT/NPS ratings (table already exists)
- **Conversation summaries** — Automatic AI-generated summaries at configurable intervals
- **Analytics** — `GET /analytics/stats` (tickets by status, messages today, avg response time)
- **Knowledge ingestion API** — `POST /knowledge/documents` with chunking + embedding
- **Agent dashboard routes** — CRUD for agent profiles, role management
- **Tests** — Integration tests for the RAG pipeline and API endpoints
- **Rate limiting** — Protect POST endpoints from abuse
