# AI Customer Support Agent

A production-oriented AI customer support backend with RAG (Retrieval-Augmented Generation), multi-channel messaging (WhatsApp via WAHA), and a normalized PostgreSQL schema on Supabase. Built with Node.js 22 + TypeScript 5.6 + Express 4.21.

## Quick Start

```bash
# Copy environment and edit variables
cp .env.example .env
# Start the agent + WAHA WhatsApp service
docker compose up --build

# Run database migration (requires .env DATABASE_URL)
cd ai-agent && npx tsx scripts/migrate.ts
```

## Architecture

```
WhatsApp → WAHA → POST /webhooks/waha → RAG Pipeline → AI Reply → WAHA → Customer
   Email    │
   Web Chat │
            ▼
       Express Routes
            │
            ▼
       Services (business logic + RAG orchestration)
            │
            ▼
       Repositories (data access via @supabase/supabase-js)
            │
            ▼
       Supabase REST API → PostgreSQL 16 + pgvector
```

**Key patterns:**
- **Repository layer** — SQL is isolated from business logic. 7 repositories, one per table
- **RAG pipeline** — embed → vector search (`match_knowledge_chunks` RPC) → build prompt → Gemini via OpenRouter → log
- **Find-or-create** — unknown WhatsApp number → auto-create customer → auto-create conversation → process → reply
- **Observability** — every AI action logged to `agent_logs` with latency, tokens, and chunk usage

## Tech Stack

| Layer            | Technology                              |
| ---------------- | --------------------------------------- |
| Runtime          | Node.js 22 (Alpine)                     |
| Language         | TypeScript 5.6 (strict)                 |
| Framework        | Express 4.21                            |
| Validation       | Zod 3.25                                |
| Database         | Supabase (PostgreSQL 16 + pgvector)     |
| AI / LLM         | OpenRouter → Gemini 2.0 Flash           |
| Embeddings       | text-embedding-3-small (1536-dim)       |
| WhatsApp         | WAHA (WhatsApp HTTP API, Docker)        |
| Vector search    | pgvector HNSW index + cosine similarity |

## Project Structure

```
├── ai-agent/
│   ├── src/
│   │   ├── index.ts              # Entry point
│   │   ├── app.ts                # Express app assembly
│   │   ├── config.ts             # Zod env validation
│   │   ├── constants/            # Typed DB enum constants
│   │   ├── types/                # TS interfaces & DTOs
│   │   ├── lib/                  # Supabase, OpenRouter, WAHA, logger clients
│   │   ├── repositories/         # 7 data access files (*.repository.ts)
│   │   ├── services/             # 7 business logic files
│   │   ├── prompts/              # System prompt templates
│   │   ├── routes/               # HTTP handlers (health, tickets, conversations, waha)
│   │   └── middleware/           # Zod validation, error handler
│   ├── scripts/migrate.ts       # Migration runner
│   └── Dockerfile
├── infra/
│   └── init.sql                  # Schema v1 (dev: with DROP TABLE)
├── supabase/migrations/
│   └── 0001_initial_schema.sql   # Schema v1 (prod: no DROP TABLE)
├── docs/
│   └── migration/MIGRATION.md    # Phase 1 → Phase 2 guide
├── CODEBASE.md                   # Full codebase documentation
├── CHANGELOG.md                  # Phase 1 → Phase 2 changelog
├── docker-compose.yml            # ai-agent + waha
└── .env                          # Credentials (gitignored)
```

## API Endpoints

| Method | Path                              | Description                          |
| ------ | --------------------------------- | ------------------------------------ |
| GET    | `/health`                         | Health check (DB connectivity)       |
| POST   | `/webhooks/waha`                  | WhatsApp webhook (RAG pipeline)      |
| POST   | `/conversations/:id/messages`     | Send message + get AI reply          |
| GET    | `/conversations/:id/messages`     | List conversation messages           |
| GET    | `/conversations/:id/ticket`       | Get ticket for conversation          |
| GET    | `/tickets`                        | List tickets                         |
| GET    | `/tickets/:id`                    | Get single ticket                    |
| POST   | `/tickets`                        | Create ticket                        |
| PATCH  | `/tickets/:id`                    | Update ticket                        |

## Database Schema (11 tables + vector search RPC)

```
customers → customer_channels (whatsapp/email/web)
    ↓
conversations → messages → agent_logs
    ├── tickets (assigned to agent_profiles → auth.users)
    ├── feedback
    └── conversation_summaries

knowledge_documents → knowledge_chunks (vector(1536) + HNSW index)
```

## Environment Variables

| Variable               | Required | Description                                |
| ---------------------- | -------- | ------------------------------------------ |
| `DATABASE_URL`         | Yes      | Supabase pooler connection string          |
| `SUPABASE_URL`         | Yes      | Supabase project URL                       |
| `SUPABASE_SERVICE_KEY` | Yes      | Supabase service_role key                  |
| `OPENROUTER_API_KEY`   | Yes      | OpenRouter API key                         |
| `WAHA_BASE_URL`        | No       | WAHA service URL (default: `http://waha:3000`) |
| `CHAT_MODEL`           | No       | LLM model (default: `google/gemini-2.0-flash-001`) |
| `EMBEDDING_MODEL`      | No       | Embedding model (default: `text-embedding-3-small`) |

## Design Decisions

- **UUIDs over SERIAL** — distributed ID generation, no info leakage, industry standard
- **CHECK constraints over enum types** — enum types are immutable in PostgreSQL; CHECK constraints can be updated with DDL
- **pgvector HNSW index** — no training step, faster query than IVFFlat, available in pgvector 0.5+
- **In-memory conversation memory** — stores last 10 exchanges per conversation for sub-millisecond context building
- **Repository pattern** — isolates SQL from business logic; changing databases means rewriting repositories only
- **Service_role key** — server-to-server backend bypasses RLS; appropriate for internal services
- **No prompt_templates table** — prompts stay in version-controlled code until A/B testing is needed

## State

| Aspect              | Status |
| ------------------- | ------ |
| Schema + migration  | Done   |
| RAG pipeline        | Done   |
| WhatsApp via WAHA   | Done   |
| Auth middleware      | TODO   |
| Knowledge ingestion  | TODO   |
| Agent dashboard     | TODO   |
| Email/web channels  | TODO   |

See [PHASES.md](./PHASES.md) for the full phase-by-phase development history, [CODEBASE.md](./CODEBASE.md) for layer-by-layer codebase documentation, and [docs/migration/MIGRATION.md](./docs/migration/MIGRATION.md) for the Phase 1 → Phase 2 migration guide.
