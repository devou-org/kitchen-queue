-- Migration: Create ai_ui_conversations and ai_ui_messages tables for Vercel AI SDK persistent chat history
-- Date: 2026-12-29

CREATE TABLE IF NOT EXISTS ai_ui_conversations (
    id VARCHAR(120) NOT NULL,
    restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    title VARCHAR(180) NOT NULL DEFAULT 'New conversation',
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (restaurant_id, id)
);

CREATE INDEX IF NOT EXISTS idx_ai_ui_conversations_rest_updated
    ON ai_ui_conversations(restaurant_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS ai_ui_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    session_id VARCHAR(120) NOT NULL DEFAULT 'default',
    message_id VARCHAR(120) NOT NULL,
    role VARCHAR(20) NOT NULL,
    parts JSONB NOT NULL,
    seq BIGSERIAL,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(restaurant_id, message_id)
);

ALTER TABLE ai_ui_messages
    ADD COLUMN IF NOT EXISTS session_id VARCHAR(120) NOT NULL DEFAULT 'default';

CREATE INDEX IF NOT EXISTS idx_ai_ui_messages_rest_seq
    ON ai_ui_messages(restaurant_id, session_id, seq ASC);
