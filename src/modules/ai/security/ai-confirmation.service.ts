import { pool } from '@/lib/db';
import crypto from 'crypto';
import { AIAgentError } from '../errors/ai-error-handler';

export type ConfirmationActionType = 'CREATE' | 'UPDATE' | 'DELETE';

export interface PendingConfirmationPreview {
  title: string;
  description?: string;
  fields: Array<{ label: string; current?: string; proposed?: string; value?: string }>;
  consequences?: string;
  recordName?: string;
}

export interface PendingActionRecord {
  id: string;
  restaurant_id: string;
  user_id: string;
  session_id: string | null;
  tool_name: string;
  action_type: ConfirmationActionType;
  args_json: any;
  preview_json: PendingConfirmationPreview;
  status: 'PENDING' | 'CONFIRMED' | 'CANCELLED' | 'EXECUTED' | 'FAILED';
  result_json?: any;
  expires_at: string;
  created_at: string;
}

export class AIConfirmationService {
  private static tableEnsured = false;

  static async ensureTable(): Promise<void> {
    if (this.tableEnsured) return;
    await pool.query(`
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
      CREATE INDEX IF NOT EXISTS idx_ai_pending_actions_rest ON ai_pending_actions(restaurant_id, status);
    `);
    this.tableEnsured = true;
  }

  static async createPendingAction(params: {
    restaurantId: string;
    userId: string;
    sessionId?: string;
    toolName: string;
    actionType: ConfirmationActionType;
    args: any;
    preview: PendingConfirmationPreview;
    ttlMinutes?: number;
  }): Promise<PendingActionRecord> {
    await this.ensureTable();
    const id = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + (params.ttlMinutes || 15) * 60 * 1000).toISOString();

    const res = await pool.query(
      `INSERT INTO ai_pending_actions (
         id, restaurant_id, user_id, session_id, tool_name, action_type, args_json, preview_json, status, expires_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, 'PENDING', $9)
       RETURNING *`,
      [
        id,
        params.restaurantId,
        params.userId,
        params.sessionId || null,
        params.toolName,
        params.actionType,
        JSON.stringify(params.args || {}),
        JSON.stringify(params.preview),
        expiresAt,
      ]
    );
    return res.rows[0];
  }

  static async claimPendingAction(
    actionId: string,
    restaurantId: string,
    decision: 'confirm' | 'cancel'
  ): Promise<PendingActionRecord> {
    await this.ensureTable();

    const nextStatus = decision === 'cancel' ? 'CANCELLED' : 'CONFIRMED';
    const res = await pool.query(
      `UPDATE ai_pending_actions
       SET status = $1, updated_at = NOW()
       WHERE id = $2 AND restaurant_id = $3 AND status = 'PENDING' AND expires_at > NOW()
       RETURNING *`,
      [nextStatus, actionId, restaurantId]
    );

    if (res.rows.length === 0) {
      const check = await pool.query(
        `SELECT status, expires_at FROM ai_pending_actions WHERE id = $1 AND restaurant_id = $2 LIMIT 1`,
        [actionId, restaurantId]
      );
      if (check.rows.length === 0) {
        throw new AIAgentError('NOT_FOUND', 'Confirmation request not found for this restaurant.', undefined, 404);
      }
      const existing = check.rows[0];
      if (existing.status !== 'PENDING') {
        throw new AIAgentError('CONFLICT', `This action was already ${existing.status.toLowerCase()}.`, undefined, 409);
      }
      throw new AIAgentError('VALIDATION_ERROR', 'This confirmation request has expired. Please ask again.', undefined, 400);
    }

    return res.rows[0];
  }

  static async markResult(actionId: string, status: 'EXECUTED' | 'FAILED', result: any): Promise<void> {
    await pool.query(
      `UPDATE ai_pending_actions
       SET status = $1, result_json = $2::jsonb, updated_at = NOW()
       WHERE id = $3`,
      [status, JSON.stringify(result ?? {}), actionId]
    );
  }
}

