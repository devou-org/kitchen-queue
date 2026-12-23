import crypto from 'crypto';
import { isToolUIPart, type UIMessage } from 'ai';
import { pool } from '@/lib/db';
import { AIAgentError } from '../errors/ai-error-handler';
import type { RestaurantAccessProfile } from '../security/ai-access-control.service';
import { AIApprovalService } from './ai-approval.service';

export async function getOrCreateV2Session(restaurantId: string, sessionId?: string | null): Promise<string> {
  if (sessionId) {
    const res = await pool.query(
      `SELECT id FROM ai_chat_sessions WHERE id = $1 AND restaurant_id = $2 LIMIT 1`,
      [sessionId, restaurantId]
    );
    if (res.rows.length > 0) return res.rows[0].id;
  }

  const created = await pool.query(
    `INSERT INTO ai_chat_sessions (restaurant_id, title) VALUES ($1, $2) RETURNING id`,
    [restaurantId, 'Business Analysis Chat']
  );
  return created.rows[0].id;
}

/**
 * Loads session messages as AI SDK v7 UIMessage[].
 * Preserves full UIMessage parts (including approval parts, signatures, providerMetadata)
 * for v7 rows, while keeping legacy rows (ui_message IS NULL) readable.
 */
export async function loadSessionUIMessages(
  sessionId: string,
  restaurantId: string,
  limit = 50
): Promise<UIMessage[]> {
  const res = await pool.query(
    `SELECT id, message_id, role, content, tool_calls, tool_results, ui_message, created_at
     FROM ai_chat_messages
     WHERE session_id = $1 AND restaurant_id = $2
     ORDER BY created_at ASC
     LIMIT $3`,
    [sessionId, restaurantId, limit]
  );

  return res.rows.map((row) => {
    if (row.ui_message && typeof row.ui_message === 'object' && Array.isArray(row.ui_message.parts)) {
      return row.ui_message as UIMessage;
    }

    // Legacy row fallback: keep old chat history readable in v7 UI
    const role: 'user' | 'assistant' = row.role === 'user' ? 'user' : 'assistant';
    const parts: any[] = [];
    if (row.content) {
      parts.push({ type: 'text', text: String(row.content) });
    }
    return {
      id: row.message_id || String(row.id),
      role,
      parts,
    } as UIMessage;
  });
}

function extractTextFromUIMessage(msg: UIMessage): string {
  return (msg.parts || [])
    .filter((p): p is { type: 'text'; text: string } => p.type === 'text' && typeof (p as any).text === 'string')
    .map((p) => p.text)
    .join('\n')
    .trim();
}

export async function saveSessionUIMessages(params: {
  sessionId: string;
  restaurantId: string;
  messages: UIMessage[];
  totalTokens?: number;
  titleHint?: string;
}): Promise<void> {
  const { sessionId, restaurantId, messages, totalTokens = 0, titleHint } = params;
  if (!messages || messages.length === 0) return;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    for (let i = 0; i < messages.length; i++) {
      const msg = messages[i];
      const msgId = msg.id || crypto.randomUUID();
      const dbRole = msg.role === 'user' ? 'user' : 'model';
      const textContent = extractTextFromUIMessage(msg);
      const isLast = i === messages.length - 1;
      const tokensForRow = isLast && dbRole === 'model' ? totalTokens : 0;

      await client.query(
        `INSERT INTO ai_chat_messages (
           session_id, restaurant_id, message_id, role, content, ui_message, tokens_used
         ) VALUES ($1, $2, $3, $4, $5, $6::json, $7)
         ON CONFLICT (session_id, message_id) WHERE message_id IS NOT NULL
         DO UPDATE SET
           content = EXCLUDED.content,
           ui_message = EXCLUDED.ui_message,
           tokens_used = CASE WHEN EXCLUDED.tokens_used > 0 THEN EXCLUDED.tokens_used ELSE ai_chat_messages.tokens_used END`,
        [sessionId, restaurantId, msgId, dbRole, textContent, JSON.stringify(msg), tokensForRow]
      );
    }

    if (titleHint) {
      await client.query(
        `UPDATE ai_chat_sessions
         SET updated_at = CURRENT_TIMESTAMP,
             title = CASE WHEN title = 'Business Analysis Chat' THEN $1 ELSE title END
         WHERE id = $2 AND restaurant_id = $3`,
        [titleHint.substring(0, 50), sessionId, restaurantId]
      );
    } else {
      await client.query(
        `UPDATE ai_chat_sessions SET updated_at = CURRENT_TIMESTAMP WHERE id = $1 AND restaurant_id = $2`,
        [sessionId, restaurantId]
      );
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error saving v2 UIMessages:', err);
  } finally {
    client.release();
  }
}

/**
 * Merges server-loaded DB history with ONLY the new user message or approval decision
 * from the client. Client-supplied history, tool inputs, or prior assistant messages are ignored.
 */
export async function mergeClientTurnWithDBHistory(params: {
  dbMessages: UIMessage[];
  clientMessages: UIMessage[];
  restaurantId: string;
  userId: string;
  accessProfile: RestaurantAccessProfile;
}): Promise<{ messages: UIMessage[]; titleHint?: string }> {
  const { dbMessages, clientMessages, restaurantId, userId, accessProfile } = params;

  if (!Array.isArray(clientMessages) || clientMessages.length === 0) {
    throw new AIAgentError('VALIDATION_ERROR', 'Message is required.', undefined, 400);
  }

  const lastClientMsg = clientMessages[clientMessages.length - 1];

  // Case 1: Approval decision on a stored pending approval in the last assistant message
  if (lastClientMsg?.role === 'assistant') {
    const lastDbMsg = dbMessages[dbMessages.length - 1];
    if (!lastDbMsg || lastDbMsg.role !== 'assistant') {
      throw new AIAgentError('VALIDATION_ERROR', 'No pending assistant approval found in session.', undefined, 400);
    }

    const clientDecisions = new Map<string, { approved: boolean; reason?: string }>();
    for (const part of lastClientMsg.parts || []) {
      if (isToolUIPart(part) && part.state === 'approval-responded' && (part as any).approval?.id) {
        const app = (part as any).approval;
        clientDecisions.set(String(app.id), {
          approved: Boolean(app.approved),
          reason: typeof app.reason === 'string' ? app.reason : undefined,
        });
      }
    }

    if (clientDecisions.size === 0) {
      throw new AIAgentError('VALIDATION_ERROR', 'No valid approval decision provided.', undefined, 400);
    }

    let matchedAny = false;
    const updatedParts = await Promise.all(
      (lastDbMsg.parts || []).map(async (dbPart: any) => {
        if (!isToolUIPart(dbPart) || dbPart.state !== 'approval-requested' || !dbPart.approval?.id) {
          return dbPart;
        }
        const decision = clientDecisions.get(String(dbPart.approval.id));
        if (!decision) return dbPart;

        matchedAny = true;
        const toolName = dbPart.type === 'dynamic-tool' ? dbPart.toolName : dbPart.type.slice(5);

        // If denied, atomically claim & mark CANCELLED in ai_pending_actions right away.
        // If approved, execute() will atomically claim it inside streamText after signature verification.
        if (!decision.approved) {
          await AIApprovalService.claimApprovalDecision({
            toolCallId: dbPart.toolCallId,
            toolName,
            restaurantId,
            userId,
            decision: 'denied',
            reason: decision.reason,
            accessProfile,
          });
        }

        return {
          ...dbPart,
          state: 'approval-responded',
          approval: {
            ...dbPart.approval,
            approved: decision.approved,
            ...(decision.reason ? { reason: decision.reason } : {}),
          },
        };
      })
    );

    if (!matchedAny) {
      throw new AIAgentError('NOT_FOUND', 'Pending approval ID does not match stored session.', undefined, 404);
    }

    const updatedDbMessages = [
      ...dbMessages.slice(0, -1),
      { ...lastDbMsg, parts: updatedParts } as UIMessage,
    ];
    return { messages: updatedDbMessages };
  }

  // Case 2: New user message
  if (lastClientMsg?.role !== 'user') {
    throw new AIAgentError('VALIDATION_ERROR', 'A user message is required.', undefined, 400);
  }

  const userText = extractTextFromUIMessage(lastClientMsg);
  if (!userText) {
    throw new AIAgentError('VALIDATION_ERROR', 'Message cannot be empty.', undefined, 400);
  }

  const sanitizedUserMsg: UIMessage = {
    id: typeof lastClientMsg.id === 'string' && lastClientMsg.id ? lastClientMsg.id : crypto.randomUUID(),
    role: 'user',
    parts: [{ type: 'text', text: userText }],
  };

  return {
    messages: [...dbMessages, sanitizedUserMsg],
    titleHint: userText,
  };
}

