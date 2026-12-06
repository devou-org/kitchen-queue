import { IAIModule, AIModuleName, AIExecutionContext } from '../ai-module.interface';
import { LOYALTY_TOOLS_DECLARATIONS } from './loyalty.declarations';
import {
  pool,
  getLoyaltySettings,
  getLoyaltyCustomersList,
  getLoyaltyTransactionsList,
  getLoyaltyRewards,
} from '@/lib/db';
import { AIConfirmationService } from '../../security/ai-confirmation.service';
import { AIAgentError } from '../../errors/ai-error-handler';

async function findLoyaltyReward(restaurantId: string, idOrName: string) {
  const { rewards } = await getLoyaltyRewards(restaurantId, 1, 100);
  const q = idOrName.trim().toLowerCase();
  return (
    rewards.find((r: any) => r.id === idOrName.trim()) ||
    rewards.find((r: any) => String(r.name || '').toLowerCase() === q) ||
    rewards.find((r: any) => String(r.name || '').toLowerCase().includes(q)) ||
    null
  );
}

export class LoyaltyAIModule implements IAIModule {
  readonly name: AIModuleName = 'loyalty';
  readonly description =
    'Customer loyalty program settings, member balances, points/visit transaction history, and loyalty rewards management.';

  getFunctionDeclarations(): any[] {
    return LOYALTY_TOOLS_DECLARATIONS;
  }

  async execute(functionName: string, args: any, context: AIExecutionContext): Promise<any> {
    const { restaurantId, userId = 'admin', sessionId } = context;

    switch (functionName) {
      case 'getLoyaltySummary': {
        const [settings, statsRes, rewardsData] = await Promise.all([
          getLoyaltySettings(restaurantId),
          pool.query(
            `SELECT
               COUNT(*)::int AS total_members,
               COALESCE(SUM(points_balance), 0)::numeric AS active_points_balance,
               COALESCE(SUM(total_points_earned), 0)::numeric AS total_points_earned,
               COALESCE(SUM(total_points_redeemed), 0)::numeric AS total_points_redeemed,
               COALESCE(SUM(total_visits), 0)::int AS total_visits
             FROM customer_loyalty
             WHERE restaurant_id = $1`,
            [restaurantId]
          ),
          getLoyaltyRewards(restaurantId, 1, 100),
        ]);

        const stats = statsRes.rows[0] || {};
        const activeRewards = (rewardsData.rewards || []).filter((r: any) => r.is_active !== false);

        return {
          is_enabled: settings?.is_enabled !== false,
          loyalty_mode: settings?.loyalty_mode || 'POINTS',
          points_earning_rate: Number(settings?.points_earning_rate ?? 0.1),
          min_order_amount: Number(settings?.min_order_amount ?? 0),
          total_members: Number(stats.total_members || 0),
          active_points_balance: Number(stats.active_points_balance || 0),
          total_points_earned: Number(stats.total_points_earned || 0),
          total_points_redeemed: Number(stats.total_points_redeemed || 0),
          total_visits: Number(stats.total_visits || 0),
          active_rewards_count: activeRewards.length,
          total_rewards_count: rewardsData.totalRecords || 0,
        };
      }

      case 'getLoyaltyCustomers': {
        const search = args?.search ? String(args.search).trim() : '';
        const limit = args?.limit ? Math.min(Number(args.limit), 50) : 20;
        const data = await getLoyaltyCustomersList(restaurantId, search, 1, limit);
        return {
          total_customers: data.totalRecords,
          customers: (data.customers || []).map((c: any) => ({
            id: c.id,
            name: c.name || 'Guest',
            phone: c.phone,
            points_balance: Number(c.points_balance || 0),
            total_points_earned: Number(c.total_points_earned || 0),
            total_points_redeemed: Number(c.total_points_redeemed || 0),
            total_visits: Number(c.total_visits || 0),
            total_spent: Number(c.total_spent || 0),
          })),
        };
      }

      case 'getLoyaltyTransactions': {
        const txType = args?.transaction_type ? String(args.transaction_type).trim() : 'ALL';
        const search = args?.search ? String(args.search).trim().toLowerCase() : '';
        const limit = args?.limit ? Math.min(Number(args.limit), 50) : 25;
        const data = await getLoyaltyTransactionsList(restaurantId, 1, search ? 100 : limit, txType);
        let txs = data.transactions || [];
        if (search) {
          txs = txs.filter((tx: any) =>
            String(tx.customer_name || '').toLowerCase().includes(search) ||
            String(tx.phone || '').toLowerCase().includes(search) ||
            String(tx.notes || '').toLowerCase().includes(search) ||
            String(tx.ticket_number || '').toLowerCase().includes(search)
          );
        }
        return {
          total_transactions: search ? txs.length : data.totalRecords,
          transactions: txs.slice(0, limit).map((tx: any) => ({
            id: tx.id,
            customer_name: tx.customer_name || 'Guest',
            customer_phone: tx.phone,
            ticket_number: tx.ticket_number || null,
            transaction_type: tx.transaction_type,
            points_delta: Number(tx.points_delta || 0),
            visit_delta: Number(tx.visit_delta || 0),
            notes: tx.notes,
            created_at: tx.created_at,
          })),
        };
      }

      case 'listLoyaltyRewards': {
        const limit = args?.limit ? Math.min(Number(args.limit), 100) : 30;
        const data = await getLoyaltyRewards(restaurantId, 1, limit);
        return {
          total_rewards: data.totalRecords,
          rewards: (data.rewards || []).map((r: any) => ({
            id: r.id,
            name: r.name,
            reward_type: r.reward_type,
            points_required: Number(r.points_required || 0),
            discount_value: Number(r.discount_value || 0),
            min_purchase_amount: Number(r.min_purchase_amount || 0),
            is_active: r.is_active !== false,
            valid_until: r.valid_until || null,
          })),
        };
      }

      case 'createLoyaltyReward': {
        const name = String(args?.name || '').trim();
        const pointsRequired = Number(args?.points_required);
        const rewardType = String(args?.reward_type || '').trim().toUpperCase();
        const discountValue = args?.discount_value !== undefined ? Number(args.discount_value) : 0;
        const minPurchase = args?.min_purchase_amount !== undefined ? Number(args.min_purchase_amount) : 0;
        const validUntil = args?.valid_until ? String(args.valid_until).trim() : null;

        if (!name) {
          throw new AIAgentError('VALIDATION_ERROR', 'Reward name is required.');
        }
        if (Number.isNaN(pointsRequired) || pointsRequired < 0) {
          throw new AIAgentError('VALIDATION_ERROR', 'Points required must be a valid non-negative number.');
        }
        if (!['DISCOUNT_AMOUNT', 'DISCOUNT_PERCENTAGE', 'FREE_ITEM'].includes(rewardType)) {
          throw new AIAgentError(
            'VALIDATION_ERROR',
            'reward_type must be DISCOUNT_AMOUNT, DISCOUNT_PERCENTAGE, or FREE_ITEM.'
          );
        }

        const pending = await AIConfirmationService.createPendingAction({
          restaurantId,
          userId,
          sessionId,
          toolName: 'createLoyaltyReward',
          actionType: 'CREATE',
          args: {
            name,
            points_required: pointsRequired,
            reward_type: rewardType,
            discount_value: rewardType === 'FREE_ITEM' ? 0 : discountValue,
            min_purchase_amount: minPurchase,
            valid_until: validUntil,
            selected_product_ids: [],
          },
          preview: {
            title: 'Create Loyalty Reward',
            recordName: name,
            fields: [
              { label: 'Reward Name', value: name },
              { label: 'Type', value: rewardType },
              { label: 'Points Required', value: `${pointsRequired} pts` },
              ...(rewardType !== 'FREE_ITEM' ? [{ label: 'Discount Value', value: String(discountValue) }] : []),
              ...(minPurchase > 0 ? [{ label: 'Min Spend', value: `₹${minPurchase}` }] : []),
              ...(validUntil ? [{ label: 'Valid Until', value: validUntil }] : []),
            ],
          },
        });

        return {
          confirmation_required: true,
          action_id: pending.id,
          action_type: 'CREATE',
          preview: pending.preview_json,
          message: `Confirmation required to create loyalty reward "${name}".`,
        };
      }

      case 'updateLoyaltyReward': {
        const query = String(args?.reward_id_or_name || '').trim();
        if (!query) {
          throw new AIAgentError('VALIDATION_ERROR', 'Please specify the loyalty reward ID or name to update.');
        }
        const existing = await findLoyaltyReward(restaurantId, query);
        if (!existing) {
          throw new AIAgentError('NOT_FOUND', `Loyalty reward matching "${query}" was not found.`);
        }

        const updates: Record<string, any> = {};
        const fields: Array<{ label: string; value: string }> = [];

        if (args?.name !== undefined) {
          updates.name = String(args.name).trim();
          fields.push({ label: 'Name', value: updates.name });
        }
        if (args?.points_required !== undefined) {
          const pts = Number(args.points_required);
          if (Number.isNaN(pts) || pts < 0) {
            throw new AIAgentError('VALIDATION_ERROR', 'points_required must be non-negative.');
          }
          updates.points_required = pts;
          fields.push({ label: 'Points Required', value: `${pts} pts` });
        }
        if (args?.discount_value !== undefined) {
          updates.discount_value = Number(args.discount_value);
          fields.push({ label: 'Discount Value', value: String(updates.discount_value) });
        }
        if (args?.min_purchase_amount !== undefined) {
          updates.min_purchase_amount = Number(args.min_purchase_amount);
          fields.push({ label: 'Min Spend', value: `₹${updates.min_purchase_amount}` });
        }
        if (args?.is_active !== undefined) {
          updates.is_active = Boolean(args.is_active);
          fields.push({ label: 'Active', value: updates.is_active ? 'Yes' : 'No' });
        }
        if (args?.valid_until !== undefined) {
          updates.valid_until = args.valid_until ? String(args.valid_until).trim() : null;
          fields.push({ label: 'Valid Until', value: updates.valid_until || 'None' });
        }

        if (Object.keys(updates).length === 0) {
          throw new AIAgentError('VALIDATION_ERROR', 'Please specify at least one field to update.');
        }

        const pending = await AIConfirmationService.createPendingAction({
          restaurantId,
          userId,
          sessionId,
          toolName: 'updateLoyaltyReward',
          actionType: 'UPDATE',
          args: {
            rewardId: existing.id,
            updates,
          },
          preview: {
            title: 'Update Loyalty Reward',
            recordName: existing.name,
            fields,
          },
        });

        return {
          confirmation_required: true,
          action_id: pending.id,
          action_type: 'UPDATE',
          preview: pending.preview_json,
          message: `Confirmation required to update loyalty reward "${existing.name}".`,
        };
      }

      case 'deleteLoyaltyReward': {
        const query = String(args?.reward_id_or_name || '').trim();
        if (!query) {
          throw new AIAgentError('VALIDATION_ERROR', 'Please specify the loyalty reward ID or name to delete.');
        }
        const existing = await findLoyaltyReward(restaurantId, query);
        if (!existing) {
          throw new AIAgentError('NOT_FOUND', `Loyalty reward matching "${query}" was not found.`);
        }

        const pending = await AIConfirmationService.createPendingAction({
          restaurantId,
          userId,
          sessionId,
          toolName: 'deleteLoyaltyReward',
          actionType: 'DELETE',
          args: {
            rewardId: existing.id,
          },
          preview: {
            title: 'Delete Loyalty Reward',
            recordName: existing.name,
            fields: [
              { label: 'Reward', value: existing.name },
              { label: 'Type', value: existing.reward_type },
              { label: 'Points Required', value: `${existing.points_required || 0} pts` },
            ],
          },
        });

        return {
          confirmation_required: true,
          action_id: pending.id,
          action_type: 'DELETE',
          preview: pending.preview_json,
          message: `Confirmation required to delete loyalty reward "${existing.name}".`,
        };
      }

      default:
        throw new Error(`Unknown function "${functionName}" in LoyaltyAIModule.`);
    }
  }
}
