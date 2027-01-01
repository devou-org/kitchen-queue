import { generateText, type UIMessage } from 'ai';
import { pool } from '@/lib/db';
import { getAIModel } from './model';

export interface AIConversationSummary {
  id: string;
  title: string;
  updated_at: string;
}

let ensureTablePromise: Promise<void> | null = null;

async function ensureAIChatHistoryTable(): Promise<void> {
  if (!ensureTablePromise) {
    ensureTablePromise = pool
      .query(
        `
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
        `
      )
      .then(() => undefined)
      .catch((err) => {
        ensureTablePromise = null;
        throw err;
      });
  }
  return ensureTablePromise;
}

function sanitizePartsForStorage(parts: UIMessage['parts']): UIMessage['parts'] {
  if (!Array.isArray(parts)) return [];
  const cleaned: UIMessage['parts'] = [];

  for (const part of parts) {
    if (!part || typeof part !== 'object') continue;

    // Skip transient streaming status chips
    if (part.type === 'data-status') continue;

    // Avoid persisting multi-MB base64 data URLs in PostgreSQL
    if (part.type === 'file' && 'url' in part && typeof part.url === 'string' && part.url.startsWith('data:')) {
      const filename = 'filename' in part && typeof part.filename === 'string' ? part.filename : 'image';
      cleaned.push({ type: 'text', text: `[Attached image: ${filename}]` });
      continue;
    }

    cleaned.push(part);
  }

  return cleaned;
}

function extractUserMessageText(message: UIMessage): string | null {
  if (message.role !== 'user' || !Array.isArray(message.parts)) return null;
  const text = message.parts
    .filter((p): p is { type: 'text'; text: string } => p.type === 'text' && typeof p.text === 'string')
    .map((p) => p.text.trim())
    .filter(Boolean)
    .join(' ');
  return text || null;
}

function deriveTitleFromMessage(message: UIMessage): string | null {
  const text = extractUserMessageText(message);
  if (!text) return null;
  return text.length > 56 ? `${text.slice(0, 56)}…` : text;
}

async function generateConversationTitle(message: UIMessage): Promise<string | null> {
  const text = extractUserMessageText(message);
  if (!text) return null;
  const fallback = text.length > 56 ? `${text.slice(0, 56)}…` : text;
  try {
    const { model } = getAIModel(process.env.AI_ROUTER_MODEL || 'gemini-3.5-flash-lite');
    const result = await generateText({
      model,
      system:
        'Generate a concise 2 to 5 word title summarizing the user message for a restaurant admin chat sidebar. Return only the plain title text, no quotes, no markdown, no trailing period.',
      prompt: text.slice(0, 400),
      maxOutputTokens: 20,
      temperature: 0.2,
    });
    const cleaned = result.text
      .replace(/^["'`]+|["'`]+$/g, '')
      .replace(/[\r\n]+/g, ' ')
      .replace(/[.!?]+$/, '')
      .trim();
    if (!cleaned) return fallback;
    return cleaned.length > 60 ? `${cleaned.slice(0, 60)}…` : cleaned;
  } catch {
    return fallback;
  }
}

export class AIChatHistoryRepository {
  static async upsertMessage(
    restaurantId: string,
    message: UIMessage,
    sessionId = 'default'
  ): Promise<void> {
    if (!restaurantId || !message?.id) return;
    await ensureAIChatHistoryTable();

    const sanitizedParts = sanitizePartsForStorage(message.parts);
    if (sanitizedParts.length === 0) return;

    const cleanSessionId = sessionId.trim() || 'default';
    let derivedTitle: string | null = null;

    if (message.role === 'user' && extractUserMessageText(message)) {
      const existing = await pool.query<{ title: string }>(
        `SELECT title FROM ai_ui_conversations WHERE restaurant_id = $1 AND id = $2 LIMIT 1`,
        [restaurantId, cleanSessionId]
      );
      const currentTitle = existing.rows[0]?.title;
      if (!currentTitle || currentTitle === 'New conversation') {
        derivedTitle = await generateConversationTitle(message);
      }
    } else {
      derivedTitle = deriveTitleFromMessage(message);
    }

    await pool.query(
      `
      INSERT INTO ai_ui_conversations (id, restaurant_id, title)
      VALUES ($1, $2, $3)
      ON CONFLICT (restaurant_id, id)
      DO UPDATE SET
        title = CASE
          WHEN ai_ui_conversations.title = 'New conversation' AND $3 != 'New conversation'
          THEN $3
          ELSE ai_ui_conversations.title
        END,
        updated_at = CURRENT_TIMESTAMP
      `,
      [cleanSessionId, restaurantId, derivedTitle || 'New conversation']
    );

    await pool.query(
      `
      INSERT INTO ai_ui_messages (restaurant_id, session_id, message_id, role, parts)
      VALUES ($1, $2, $3, $4, $5::jsonb)
      ON CONFLICT (restaurant_id, message_id)
      DO UPDATE SET
        session_id = EXCLUDED.session_id,
        role = EXCLUDED.role,
        parts = EXCLUDED.parts
      `,
      [restaurantId, cleanSessionId, message.id, message.role, JSON.stringify(sanitizedParts)]
    );
  }

  static async listConversations(
    restaurantId: string,
    search = '',
    limit = 30
  ): Promise<AIConversationSummary[]> {
    if (!restaurantId) return [];
    await ensureAIChatHistoryTable();

    const q = search.trim();
    const res = q
      ? await pool.query(
          `
          SELECT id, title, updated_at
          FROM ai_ui_conversations
          WHERE restaurant_id = $1 AND title ILIKE $2
          ORDER BY updated_at DESC
          LIMIT $3
          `,
          [restaurantId, `%${q}%`, limit]
        )
      : await pool.query(
          `
          SELECT id, title, updated_at
          FROM ai_ui_conversations
          WHERE restaurant_id = $1
          ORDER BY updated_at DESC
          LIMIT $2
          `,
          [restaurantId, limit]
        );

    return res.rows.map((r) => ({
      id: String(r.id),
      title: String(r.title || 'New conversation'),
      updated_at: r.updated_at ? new Date(r.updated_at).toISOString() : '',
    }));
  }

  static async getMessagesByRestaurant(
    restaurantId: string,
    sessionId = 'default',
    limit = 50
  ): Promise<UIMessage[]> {
    if (!restaurantId) return [];
    await ensureAIChatHistoryTable();

    const res = await pool.query(
      `
      SELECT message_id, role, parts
      FROM ai_ui_messages
      WHERE restaurant_id = $1 AND session_id = $2
      ORDER BY seq DESC
      LIMIT $3
      `,
      [restaurantId, sessionId || 'default', limit]
    );

    return res.rows.reverse().map((row) => ({
      id: String(row.message_id),
      role: row.role as UIMessage['role'],
      parts: Array.isArray(row.parts) ? row.parts : [],
    }));
  }

  static async clearMessagesByRestaurant(
    restaurantId: string,
    sessionId?: string
  ): Promise<void> {
    if (!restaurantId) return;
    await ensureAIChatHistoryTable();
    if (sessionId) {
      await pool.query(
        `DELETE FROM ai_ui_messages WHERE restaurant_id = $1 AND session_id = $2`,
        [restaurantId, sessionId]
      );
      await pool.query(
        `DELETE FROM ai_ui_conversations WHERE restaurant_id = $1 AND id = $2`,
        [restaurantId, sessionId]
      );
    } else {
      await pool.query(`DELETE FROM ai_ui_messages WHERE restaurant_id = $1`, [restaurantId]);
      await pool.query(`DELETE FROM ai_ui_conversations WHERE restaurant_id = $1`, [restaurantId]);
    }
  }
}
