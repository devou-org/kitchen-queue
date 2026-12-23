-- AI SDK v7 migration:
-- 1. Persist full UIMessage JSON (preserving key order) on ai_chat_messages while keeping legacy columns readable.
-- 2. Extend ai_pending_actions with tool_call_id uniqueness, approval_id, and audit columns for atomic approval claiming.

ALTER TABLE ai_chat_messages
  ADD COLUMN IF NOT EXISTS message_id TEXT NULL,
  ADD COLUMN IF NOT EXISTS ui_message JSON NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_chat_messages_session_msg_id
  ON ai_chat_messages (session_id, message_id)
  WHERE message_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS ai_pending_actions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  user_id VARCHAR(255) NOT NULL,
  session_id UUID,
  tool_name VARCHAR(100) NOT NULL,
  action_type VARCHAR(20) NOT NULL,
  args_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  preview_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
  result_json JSONB,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE ai_pending_actions
  ADD COLUMN IF NOT EXISTS tool_call_id TEXT NULL,
  ADD COLUMN IF NOT EXISTS approval_id TEXT NULL,
  ADD COLUMN IF NOT EXISTS approved_by VARCHAR(255) NULL,
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS decision VARCHAR(20) NULL,
  ADD COLUMN IF NOT EXISTS decision_reason TEXT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_pending_actions_tool_call_id
  ON ai_pending_actions (tool_call_id)
  WHERE tool_call_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_ai_pending_actions_rest
  ON ai_pending_actions (restaurant_id, status);

