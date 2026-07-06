-- =============================================================================
-- AI Customer Support Agent — Database Schema v1.0
-- =============================================================================
-- This schema is designed for a multi-channel AI customer support platform.
-- It uses Supabase (PostgreSQL 15+) with pgvector for RAG similarity search.
--
-- Migration: Phase 1 (flat CRUD) → Phase 2 (normalized domain model)
-- Applied: 2026-07-06
-- =============================================================================

-- Required extension for vector similarity search
CREATE EXTENSION IF NOT EXISTS vector;

-- =============================================================================
-- Trigger function: automatically update updated_at on row modification
-- =============================================================================
-- Applied to every table that has an updated_at column.
-- Prevents drift between application-level updates and direct SQL modifications.
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- =============================================================================
-- 1. CUSTOMERS
-- =============================================================================
-- Central identity table for all customer-facing entities.
-- No dependency on Supabase Auth — customers are anonymous, channel-based identities.
-- Supported by customer_channels for multi-channel resolution.
-- =============================================================================
DROP TABLE IF EXISTS customers CASCADE;

CREATE TABLE customers (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    display_name TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER set_updated_at BEFORE UPDATE ON customers
    FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- =============================================================================
-- 2. CUSTOMER CHANNELS
-- =============================================================================
-- Maps a customer to one or more communication channels.
-- verified: true if the channel ownership has been confirmed
--   WhatsApp → true on first incoming message
--   Email    → false until user clicks confirmation link
--   Web Chat → true (session exists)
-- =============================================================================
DROP TABLE IF EXISTS customer_channels CASCADE;

CREATE TABLE customer_channels (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    channel     TEXT NOT NULL CHECK (channel IN ('whatsapp', 'email', 'webchat')),
    external_id TEXT NOT NULL,
    is_primary  BOOLEAN NOT NULL DEFAULT false,
    verified    BOOLEAN NOT NULL DEFAULT false,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Enforce one channel+external_id combination (prevents duplicate registrations)
CREATE UNIQUE INDEX IF NOT EXISTS idx_channels_unique
    ON customer_channels(channel, external_id);

-- Fast lookup by customer
CREATE INDEX IF NOT EXISTS idx_channels_customer
    ON customer_channels(customer_id);

-- =============================================================================
-- 3. AGENT PROFILES
-- =============================================================================
-- Extends Supabase Auth.users for support staff.
-- References auth.users(id) — row is created when an admin signs up.
-- =============================================================================
DROP TABLE IF EXISTS agent_profiles CASCADE;

CREATE TABLE agent_profiles (
    id          UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    display_name TEXT NOT NULL,
    role        TEXT NOT NULL DEFAULT 'agent' CHECK (role IN ('agent', 'admin', 'superadmin')),
    avatar_url  TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =============================================================================
-- 4. CONVERSATIONS
-- =============================================================================
-- A chat session between a customer and the support system.
-- status: OPEN → WAITING → ESCALATED → CLOSED
-- =============================================================================
DROP TABLE IF EXISTS conversations CASCADE;

CREATE TABLE conversations (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    channel     TEXT NOT NULL CHECK (channel IN ('whatsapp', 'email', 'webchat')),
    status      TEXT NOT NULL DEFAULT 'OPEN'
                CHECK (status IN ('OPEN', 'WAITING', 'ESCALATED', 'CLOSED')),
    summary     TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER set_updated_at BEFORE UPDATE ON conversations
    FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE INDEX IF NOT EXISTS idx_conversations_customer
    ON conversations(customer_id);

-- =============================================================================
-- 5. MESSAGES
-- =============================================================================
-- Every message in a conversation, whether from customer, AI, agent, or system.
-- sender_type identifies WHO sent it, not the channel.
-- metadata stores per-message observability and AI context:
--   { "intent": "refund", "language": "en", "confidence": 0.91,
--     "attachments": [], "retrieval_ids": ["chunk-uuid-1", ...],
--     "moderation": { "flagged": false } }
-- =============================================================================
DROP TABLE IF EXISTS messages CASCADE;

CREATE TABLE messages (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id   UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    sender_type       TEXT NOT NULL
                      CHECK (sender_type IN ('customer', 'assistant', 'agent', 'system')),
    content           TEXT NOT NULL,
    model             TEXT,
    tokens_prompt     INTEGER,
    tokens_completion INTEGER,
    latency_ms        INTEGER,
    metadata          JSONB NOT NULL DEFAULT '{}',
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_messages_conversation
    ON messages(conversation_id);

CREATE INDEX IF NOT EXISTS idx_messages_created
    ON messages(created_at);

-- =============================================================================
-- 6. TICKETS
-- =============================================================================
-- An issue or request that requires human agent attention.
-- Links to a conversation — a ticket is created FROM a conversation, not the
-- other way around. This allows tracking across multiple interactions.
-- =============================================================================
DROP TABLE IF EXISTS tickets CASCADE;

CREATE TABLE tickets (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id   UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    assigned_agent_id UUID REFERENCES agent_profiles(id),
    status            TEXT NOT NULL DEFAULT 'OPEN'
                      CHECK (status IN ('OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED')),
    priority          TEXT NOT NULL DEFAULT 'MEDIUM'
                      CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH', 'URGENT')),
    category          TEXT,
    resolution        TEXT,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resolved_at       TIMESTAMPTZ,
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER set_updated_at BEFORE UPDATE ON tickets
    FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE INDEX IF NOT EXISTS idx_tickets_status
    ON tickets(status);

CREATE INDEX IF NOT EXISTS idx_tickets_assigned
    ON tickets(assigned_agent_id);

-- =============================================================================
-- 7. FEEDBACK
-- =============================================================================
-- CSAT/NPS-style ratings collected after conversation resolution.
-- =============================================================================
DROP TABLE IF EXISTS feedback CASCADE;

CREATE TABLE feedback (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    rating          INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
    comment         TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =============================================================================
-- 8. AGENT LOGS
-- =============================================================================
-- Operational audit trail for every AI action.
-- Indispensable for debugging AI behavior, measuring latency, and tracking costs.
-- =============================================================================
DROP TABLE IF EXISTS agent_logs CASCADE;

CREATE TABLE agent_logs (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    action          TEXT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'SUCCESS'
                    CHECK (status IN ('SUCCESS', 'ERROR', 'RETRY', 'TIMEOUT')),
    latency_ms      INTEGER,
    metadata        JSONB NOT NULL DEFAULT '{}',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =============================================================================
-- 9. KNOWLEDGE DOCUMENTS
-- =============================================================================
-- Metadata for ingested knowledge base documents.
-- checksum: SHA256 of the original file — enables deduplication and incremental
-- updates without re-ingesting unchanged content.
-- =============================================================================
DROP TABLE IF EXISTS knowledge_documents CASCADE;

CREATE TABLE knowledge_documents (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title      TEXT NOT NULL,
    source     TEXT,
    file_name  TEXT,
    file_type  TEXT,
    checksum   TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER set_updated_at BEFORE UPDATE ON knowledge_documents
    FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE UNIQUE INDEX IF NOT EXISTS idx_documents_checksum
    ON knowledge_documents(checksum)
    WHERE checksum IS NOT NULL;

-- =============================================================================
-- 10. KNOWLEDGE CHUNKS
-- =============================================================================
-- The heart of RAG. Documents are split into chunks, each chunk gets its own
-- vector embedding for similarity search.
--
-- Embedding dimension: 1536 (text-embedding-3-small)
-- Changing the embedding model requires:
--   1. Re-embedding all chunks with the new model
--   2. ALTER TABLE knowledge_chunks ALTER COLUMN embedding TYPE vector(N)
--   3. Rebuilding the HNSW index
-- =============================================================================
DROP TABLE IF EXISTS knowledge_chunks CASCADE;

CREATE TABLE knowledge_chunks (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id  UUID NOT NULL REFERENCES knowledge_documents(id) ON DELETE CASCADE,
    chunk_number INTEGER NOT NULL,
    content      TEXT NOT NULL,
    embedding    vector(1536),
    metadata     JSONB NOT NULL DEFAULT '{}',
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Guarantee no duplicate chunk numbers within a document
CREATE UNIQUE INDEX IF NOT EXISTS idx_chunks_document_chunk
    ON knowledge_chunks(document_id, chunk_number);

CREATE INDEX IF NOT EXISTS idx_chunks_document
    ON knowledge_chunks(document_id);

-- HNSW vector index for approximate nearest neighbor search.
-- vector_cosine_ops matches the <=> operator used in match_knowledge_chunks.
-- Without this index, similarity search degrades to O(n) sequential scan.
CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_embedding
    ON knowledge_chunks
    USING hnsw (embedding vector_cosine_ops);

-- =============================================================================
-- 11. CONVERSATION SUMMARIES
-- =============================================================================
-- Versioned summaries generated by the AI at configurable intervals.
-- Keeping versions enables analysis of how understanding evolved over time.
-- =============================================================================
DROP TABLE IF EXISTS conversation_summaries CASCADE;

CREATE TABLE conversation_summaries (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    summary         TEXT NOT NULL,
    message_count   INTEGER NOT NULL DEFAULT 0,
    model           TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =============================================================================
-- RAG VECTOR SEARCH FUNCTION
-- =============================================================================
-- Called from the application via supabase.rpc("match_knowledge_chunks", {...})
-- Returns chunks sorted by cosine similarity with configurable threshold/limit.
--
-- The <=> operator computes cosine distance (0 = identical, 2 = opposite).
-- 1 - distance converts to similarity (1 = identical, 0 = unrelated).
-- =============================================================================
CREATE OR REPLACE FUNCTION match_knowledge_chunks(
    query_embedding vector(1536),
    match_threshold float DEFAULT 0.75,
    match_count int DEFAULT 5
)
RETURNS TABLE(
    id          UUID,
    document_id UUID,
    chunk_number INTEGER,
    content     TEXT,
    similarity  FLOAT,
    metadata    JSONB
)
LANGUAGE plpgsql
AS $$
BEGIN
    RETURN QUERY
    SELECT
        kc.id,
        kc.document_id,
        kc.chunk_number,
        kc.content,
        1 - (kc.embedding <=> query_embedding) AS similarity,
        kc.metadata
    FROM knowledge_chunks kc
    WHERE kc.embedding IS NOT NULL
      AND 1 - (kc.embedding <=> query_embedding) > match_threshold
    ORDER BY kc.embedding <=> query_embedding
    LIMIT match_count;
END;
$$;
