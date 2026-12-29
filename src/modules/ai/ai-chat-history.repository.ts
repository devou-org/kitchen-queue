import type { UIMessage } from 'ai';
import { pool } from '@/lib/db';

let ensureTablePromise: Promise<void> | null = null;

async function ensureAIChatHistoryTable(): Promise<void> {
  if (!ensureTablePromise) {
    ensureTablePromise = pool
      .query(
        `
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

export class AIChatHistoryRepository {
  static async upsertMessage(restaurantId: string, message: UIMessage): Promise<void> {
    if (!restaurantId || !message?.id) return;
    await ensureAIChatHistoryTable();

    const sanitizedParts = sanitizePartsForStorage(message.parts);
    if (sanitizedParts.length === 0) return;

    await pool.query(
      `
      INSERT INTO ai_ui_messages (restaurant_id, message_id, role, parts)
      VALUES ($1, $2, $3, $4::jsonb)
      ON CONFLICT (restaurant_id, message_id)
      DO UPDATE SET
        role = EXCLUDED.role,
        parts = EXCLUDED.parts
      `,
      [restaurantId, message.id, message.role, JSON.stringify(sanitizedParts)]
    );
  }

  static async getMessagesByRestaurant(
    restaurantId: string,
    limit = 50
  ): Promise<UIMessage[]> {
    if (!restaurantId) return [];
    await ensureAIChatHistoryTable();

    const res = await pool.query(
      `
      SELECT message_id, role, parts
      FROM ai_ui_messages
      WHERE restaurant_id = $1
      ORDER BY seq DESC
      LIMIT $2
      `,
      [restaurantId, limit]
    );

    return res.rows.reverse().map((row) => ({
      id: String(row.message_id),
      role: row.role as UIMessage['role'],
      parts: Array.isArray(row.parts) ? row.parts : [],
    }));
  }

  static async clearMessagesByRestaurant(restaurantId: string): Promise<void> {
    if (!restaurantId) return;
    await ensureAIChatHistoryTable();
    await pool.query(`DELETE FROM ai_ui_messages WHERE restaurant_id = $1`, [restaurantId]);
  }
}

