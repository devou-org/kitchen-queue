-- Rollback for 20261223_ai_sdk_v7_migration.sql
-- Drops only the columns and indexes added for AI SDK v7; preserves existing tables and legacy data.

DROP INDEX IF EXISTS idx_ai_chat_messages_session_msg_id;
ALTER TABLE ai_chat_messages
  DROP COLUMN IF EXISTS ui_message,
  DROP COLUMN IF EXISTS message_id;

DROP INDEX IF EXISTS idx_ai_pending_actions_tool_call_id;
ALTER TABLE ai_pending_actions
  DROP COLUMN IF EXISTS decision_reason,
  DROP COLUMN IF EXISTS decision,
  DROP COLUMN IF EXISTS approved_at,
  DROP COLUMN IF EXISTS approved_by,
  DROP COLUMN IF EXISTS approval_id,
  DROP COLUMN IF EXISTS tool_call_id;

