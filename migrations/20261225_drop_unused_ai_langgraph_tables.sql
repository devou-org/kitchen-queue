-- Migration: Drop unused LangGraph & legacy AI chat/confirmation tables
-- Date: 2026-12-25
--
-- Replaced by Vercel AI SDK (session-only useChat + client-side toolApproval):
--   - ai_langgraph_writes       (LangGraph checkpointer writes)
--   - ai_langgraph_checkpoints  (LangGraph checkpointer snapshots)
--   - ai_pending_actions        (Legacy /api/ai/confirm pending action queue)
--   - ai_chat_messages          (Legacy Postgres chat history)
--   - ai_chat_sessions          (Legacy Postgres chat sessions)
--
-- Preserved active AI tables:
--   - ai_credits, gemini_config, gemini_daily_usage,
--     gemini_request_config, gemini_usage, gemini_usage_monthly

DROP TABLE IF EXISTS ai_langgraph_writes CASCADE;
DROP TABLE IF EXISTS ai_langgraph_checkpoints CASCADE;
DROP TABLE IF EXISTS ai_pending_actions CASCADE;
DROP TABLE IF EXISTS ai_chat_messages CASCADE;
DROP TABLE IF EXISTS ai_chat_sessions CASCADE;

