# Changelog

## Phase 2 — AI Knowledge & RAG

### What changed

**Database (full schema rewrite)**

| Old | New |
|-----|-----|
| `tickets` (flat: customer_name, email directly on row) | `tickets` (references conversations, assigned to agents) |
| `conversations` (was a messages table, FK to tickets) | `conversations` (real conversation, FK to customers) |
| `knowledge_documents` (single table, one embedding per doc) | `knowledge_documents` + `knowledge_chunks` (chunked RAG) |
| — | `customers` (identity table, no auth dependency) |
| — | `customer_channels` (WhatsApp/email/web) |
| — | `messages` (proper message log with sender_type, model, tokens, latency) |
| — | `agent_profiles` (extends `auth.users`) |
| — | `feedback`, `agent_logs` |
| — | `conversation_summaries` (versioned summaries) |
| — | `match_knowledge_chunks` RPC function (pgvector cosine search) |

**Database driver**

| Old | New |
|-----|-----|
| `pg.Pool` (raw PostgreSQL) | `@supabase/supabase-js` (Supabase REST client) |
| `lib/db.ts` | `lib/supabase.ts` |
| PostgreSQL 16 (local Docker) | Supabase (managed PostgreSQL + pgvector) |

**Architecture**

| Old | New |
|-----|-----|
| Simple CRUD with inline SQL in services | Repository layer (7 repos) |
| Flat ticket → conversation → role/message | Customer → Channel → Conversation → Messages + Ticket |
| No AI logic wired (client initialized only) | Full RAG pipeline: embed → vector search → prompt → LLM → log |
| No auth model | Customers (anonymous) vs Agent Profiles (Supabase Auth) |

**Infrastructure**

| Old | New |
|-----|-----|
| `docker-compose`: ai-agent + postgres | ai-agent + waha (WhatsApp HTTP API) |
| `postgres:16` image | Database fully managed by Supabase |
| Local volume for persistence | — |

**New files (22 added)**

```
lib/supabase.ts
repositories/customer.repository.ts
repositories/customer-channel.repository.ts
repositories/conversation.repository.ts
repositories/message.repository.ts
repositories/ticket.repository.ts
repositories/knowledge.repository.ts
repositories/profile.repository.ts
services/ai-service.ts
services/embedding-service.ts
services/knowledge-service.ts
services/rag-service.ts
services/memory-service.ts
prompts/support-system.ts
routes/waha.ts
scripts/migrate.ts
```

---

### Purpose of the changes

1. **Separate customers from agents** — WhatsApp users, website visitors, and email contacts don't have Supabase accounts. They're `customers` with `customer_channels`. Staff log in via Supabase Auth as `agent_profiles`.

2. **Real RAG pipeline** — The old schema stored one embedding per document. The new schema splits documents into `knowledge_chunks`, each with its own `vector(1536)` embedding, searched via the `match_knowledge_chunks` Postgres function.

3. **Production monitoring** — `messages` tracks tokens and latency per-message. `agent_logs` records every AI action. `conversation_summaries` keeps versioned summaries.

4. **Multi-channel support** — `customer_channels` decouples identity from channel. Adding email or web chat later means adding a new row, not a schema migration.

5. **Supabase ecosystem** — Using `@supabase/supabase-js` opens the door to Supabase Auth, RLS policies, real-time subscriptions, and edge functions.

---

### Advantages

- **Data model scales** — customer → channels → conversations → messages handles any channel without schema changes.
- **Observability baked in** — every AI response is logged with model, tokens, latency. Debugging "why did the AI say that" goes from guesswork to a SQL query.
- **Zero-cost RAG** — pgvector inside Supabase free tier + OpenRouter free models = no infra cost for embedding/vector search.
- **Auth separation** — customers are anonymous identities; agents use Supabase Auth. No confusing shared tables.
- **Chunked knowledge base** — production RAG requires chunking. The new schema supports arbitrary chunk sizes and numbers per document.

### Disadvantages

- **Supabase vendor lock-in** — switching away from Supabase means rewriting the repository layer for a different client.
- **Supabase JS client overhead** — REST API calls instead of direct pg wire protocol adds ~5-20ms per query compared to raw `pg.Pool`.
- **IPv4 dependency for pooler** — Supabase direct connection is IPv6-only. The pooler (IPv4) may have connection limits on the free tier.
- **In-memory memory service** — `memory-service.ts` stores conversation history in a Map. Restarting the server loses context. A production system would back this with Redis or the database.
- **No auth middleware yet** — routes are unprotected. Anyone can call any endpoint. Supabase Auth + RLS policies are scoped out for now.
- **No document ingestion pipeline** — knowledge documents must be added via API or SQL. No chunking strategy, no file upload, no PDF parsing.
