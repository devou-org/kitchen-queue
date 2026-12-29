-- Migration: Create ai_ui_messages table for Vercel AI SDK persistent chat history
-- Date: 2026-12-29

CREATE TABLE IF NOT EXISTS ai_ui_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
    message_id VARCHAR(120) NOT NULL,
    role VARCHAR(20) NOT NULL,
    parts JSONB NOT NULL,
    seq BIGSERIAL,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(restaurant_id, message_id)
);

CREATE INDEX IF NOT EXISTS idx_ai_ui_messages_rest_seq
    ON ai_ui_messages(restaurant_id, seq ASC);
