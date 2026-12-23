import crypto from 'crypto';
import { pool } from '@/lib/db';
import { AIAgentError } from '../errors/ai-error-handler';
import { AIAccessControlService, type RestaurantAccessProfile } from '../security/ai-access-control.service';
import type {
  ClaimedApprovalRecord,
  ConfirmationActionType,
  PendingConfirmationPreview,
} from './ai-write-executor';

export class AIApprovalService {
  /**
   * Stores a pending approval keyed by unique toolCallId.
   * If toolCallId already exists, it does not overwrite or duplicate it.
   */
  static async recordPendingApproval(params: {
    toolCallId: string;
    approvalId?: string;
    restaurantId: string;
    userId: string;
    sessionId?: string | null;
    toolName: string;
    actionType: ConfirmationActionType;
    args: Record<string, any>;
    preview: PendingConfirmationPreview;
    ttlMinutes?: number;
  }): Promise<{ id: string; toolCallId: string; expiresAt: string }> {
    const id = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + (params.ttlMinutes || 15) * 60 * 1000).toISOString();

    const res = await pool.query(
      `INSERT INTO ai_pending_actions (
         id, tool_call_id, approval_id, restaurant_id, user_id, session_id,
         tool_name, action_type, args_json, preview_json, status, expires_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb, 'PENDING', $11)
       ON CONFLICT (tool_call_id) WHERE tool_call_id IS NOT NULL
       DO NOTHING
       RETURNING id, tool_call_id, expires_at`,
      [
        id,
        params.toolCallId,
        params.approvalId || null,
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

    if (res.rows.length > 0) {
      return {
        id: res.rows[0].id,
        toolCallId: res.rows[0].tool_call_id,
        expiresAt: res.rows[0].expires_at,
      };
    }

    const existing = await pool.query(
      `SELECT id, tool_call_id, expires_at FROM ai_pending_actions WHERE tool_call_id = $1 LIMIT 1`,
      [params.toolCallId]
    );
    return {
      id: existing.rows[0]?.id || id,
      toolCallId: params.toolCallId,
      expiresAt: existing.rows[0]?.expires_at || expiresAt,
    };
  }

  /**
   * Re-checks permissions, verifies toolCallId + toolName + restaurantId + userId + expiry,
   * and atomically claims the pending approval so it can never run twice.
   */
  static async claimApprovalDecision(params: {
    toolCallId: string;
    toolName: string;
    restaurantId: string;
    userId: string;
    decision: 'approved' | 'denied';
    reason?: string;
    accessProfile: RestaurantAccessProfile;
  }): Promise<ClaimedApprovalRecord> {
    if (params.decision === 'approved') {
      AIAccessControlService.assertToolAuthorized(params.toolName, params.accessProfile);
    }

    const nextStatus = params.decision === 'denied' ? 'CANCELLED' : 'CONFIRMED';

    const res = await pool.query(
      `UPDATE ai_pending_actions
       SET status = $1,
           decision = $2,
           decision_reason = $3,
           approved_by = $4,
           approved_at = NOW(),
           updated_at = NOW()
       WHERE tool_call_id = $5
         AND restaurant_id = $6
         AND user_id = $7
         AND tool_name = $8
         AND status = 'PENDING'
         AND expires_at > NOW()
       RETURNING *`,
      [
        nextStatus,
        params.decision,
        params.reason || null,
        params.userId,
        params.toolCallId,
        params.restaurantId,
        params.userId,
        params.toolName,
      ]
    );

    if (res.rows.length === 0) {
      const check = await pool.query(
        `SELECT restaurant_id, user_id, tool_name, status, expires_at
         FROM ai_pending_actions
         WHERE tool_call_id = $1
         LIMIT 1`,
        [params.toolCallId]
      );

      if (check.rows.length === 0) {
        throw new AIAgentError('NOT_FOUND', 'Approval request not found.', undefined, 404);
      }

      const row = check.rows[0];
      if (row.restaurant_id !== params.restaurantId || row.user_id !== params.userId || row.tool_name !== params.toolName) {
        throw new AIAgentError('FORBIDDEN', 'Approval request does not match your session or tool.', undefined, 403);
      }
      if (row.status !== 'PENDING') {
        throw new AIAgentError('CONFLICT', `This approval was already ${String(row.status).toLowerCase()}.`, undefined, 409);
      }
      throw new AIAgentError('VALIDATION_ERROR', 'This approval request has expired. Please ask again.', undefined, 400);
    }

    return res.rows[0] as ClaimedApprovalRecord;
  }

  static async markResult(actionId: string, status: 'EXECUTED' | 'FAILED', result: unknown): Promise<void> {
    await pool.query(
      `UPDATE ai_pending_actions
       SET status = $1, result_json = $2::jsonb, updated_at = NOW()
       WHERE id = $3`,
      [status, JSON.stringify(result ?? {}), actionId]
    );
  }
}

