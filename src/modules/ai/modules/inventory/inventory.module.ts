import { IAIModule, AIModuleName, AIExecutionContext, AIToolMetadata } from '../ai-module.interface';
import { INVENTORY_TOOLS_DECLARATIONS, INVENTORY_TOOL_METADATA } from './inventory.declarations';
import {
  getInventorySummary,
  listLowStockIngredients,
  findIngredient,
} from '@/modules/inventory/inventory.service';
import {
  getInventoryItems,
  getPurchaseOrders,
  getWastageRecords,
} from '@/lib/inventory';
import { AIConfirmationService } from '../../security/ai-confirmation.service';
import { AIAgentError } from '../../errors/ai-error-handler';

export class InventoryAIModule implements IAIModule {
  readonly name: AIModuleName = 'inventory';
  readonly description = 'Inventory tracking, raw ingredient stock levels, low-stock restocking alerts, and stock quantity updates.';

  getFunctionDeclarations(): any[] {
    return INVENTORY_TOOLS_DECLARATIONS;
  }

  getToolMetadata(): Record<string, AIToolMetadata> {
    return INVENTORY_TOOL_METADATA;
  }

  async execute(functionName: string, args: any, context: AIExecutionContext): Promise<any> {
    const { restaurantId, userId = 'admin', sessionId } = context;

    switch (functionName) {
      case 'getInventorySummary':
        return await getInventorySummary(restaurantId);

      case 'listLowStockIngredients':
        return await listLowStockIngredients(restaurantId);

      case 'updateIngredientStock': {
        const target = String(args?.ingredient_name_or_id || '').trim();
        const newQty = Number(args?.new_quantity);
        if (!target || Number.isNaN(newQty) || newQty < 0) {
          throw new AIAgentError('VALIDATION_ERROR', 'Please provide a valid ingredient name and non-negative quantity.');
        }

        const current = await findIngredient(restaurantId, target);
        if (!current) {
          throw new AIAgentError('NOT_FOUND', `Could not find an active ingredient matching "${target}".`);
        }

        const pending = await AIConfirmationService.createPendingAction({
          restaurantId,
          userId,
          sessionId,
          toolName: 'updateIngredientStock',
          actionType: 'UPDATE',
          args: { itemId: current.id, itemName: current.name, newQuantity: newQty, unit: current.unit },
          preview: {
            title: `Update ${current.name} Stock`,
            recordName: current.name,
            fields: [
              { label: 'Ingredient', value: current.name },
              {
                label: 'Stock Quantity',
                current: `${current.current_stock} ${current.unit}`,
                proposed: `${newQty} ${current.unit}`,
              },
            ],
          },
        });

        return {
          confirmation_required: true,
          action_id: pending.id,
          action_type: 'UPDATE',
          preview: pending.preview_json,
          message: `Confirmation required to update "${current.name}" stock from ${current.current_stock} ${current.unit} to ${newQty} ${current.unit}.`,
        };
      }

      case 'listIngredients': {
        const rawStatus = args?.status ? String(args.status).toUpperCase() : 'ALL';
        const statusFilter: 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK' | undefined =
          rawStatus === 'AVAILABLE' || rawStatus === 'IN_STOCK'
            ? 'IN_STOCK'
            : rawStatus === 'LOW_STOCK'
              ? 'LOW_STOCK'
              : rawStatus === 'OUT_OF_STOCK'
                ? 'OUT_OF_STOCK'
                : undefined;
        const limit = args?.limit ? Math.min(Number(args.limit), 100) : 30;
        const items = await getInventoryItems(restaurantId, {
          search: args?.search ? String(args.search).trim() : undefined,
          status: statusFilter,
          is_active: true,
        });
        return {
          total_ingredients: items.length,
          ingredients: items.slice(0, limit).map((i: any) => ({
            id: i.id,
            name: i.name,
            unit: i.unit,
            current_stock: Number(i.current_stock || 0),
            min_stock: Number(i.min_stock || 0),
            cost_per_unit: Number(i.cost_per_unit || 0),
            category_name: i.category_name || 'Uncategorized',
            status: Number(i.current_stock || 0) <= 0 ? 'OUT_OF_STOCK' : Number(i.current_stock || 0) <= Number(i.min_stock || 0) ? 'LOW_STOCK' : 'AVAILABLE',
          })),
        };
      }

      case 'listInventoryPurchases': {
        const limit = args?.limit ? Math.min(Number(args.limit), 50) : 20;
        const purchases = await getPurchaseOrders(restaurantId);
        return {
          total_purchases: purchases.length,
          purchases: purchases.slice(0, limit).map((p: any) => ({
            id: p.id,
            invoice_number: p.invoice_number,
            supplier_name: p.supplier_name || 'Direct',
            purchase_date: p.purchase_date,
            total_amount: Number(p.total_amount || 0),
            payment_status: p.payment_status,
            items_count: Array.isArray(p.items) ? p.items.length : p.item_count || 0,
          })),
        };
      }

      case 'listWastageLogs': {
        const limit = args?.limit ? Math.min(Number(args.limit), 50) : 20;
        const logs = await getWastageRecords(restaurantId);
        return {
          total_wastage_logs: logs.length,
          wastage_logs: logs.slice(0, limit).map((w: any) => ({
            id: w.id,
            item_name: w.item_name,
            quantity: Number(w.quantity || 0),
            unit: w.unit,
            cost_impact: Number(w.cost_impact || 0),
            reason: w.reason,
            created_at: w.created_at,
          })),
        };
      }

      case 'addIngredient': {
        const name = String(args?.name || '').trim();
        const unit = String(args?.unit || '').trim();
        const currentStock = args?.current_stock !== undefined ? Number(args.current_stock) : 0;
        const minStock = args?.min_stock !== undefined ? Number(args.min_stock) : 5;
        const costPerUnit = args?.cost_per_unit !== undefined ? Number(args.cost_per_unit) : 0;

        if (!name || !unit) {
          throw new AIAgentError('VALIDATION_ERROR', 'Ingredient name and unit are required.');
        }
        if (Number.isNaN(currentStock) || currentStock < 0 || Number.isNaN(minStock) || minStock < 0 || Number.isNaN(costPerUnit) || costPerUnit < 0) {
          throw new AIAgentError('VALIDATION_ERROR', 'Stock, min_stock, and cost_per_unit must be valid non-negative numbers.');
        }

        const pending = await AIConfirmationService.createPendingAction({
          restaurantId,
          userId,
          sessionId,
          toolName: 'addIngredient',
          actionType: 'CREATE',
          args: {
            name,
            unit,
            current_stock: currentStock,
            min_stock: minStock,
            cost_per_unit: costPerUnit,
          },
          preview: {
            title: 'Add New Ingredient',
            recordName: name,
            fields: [
              { label: 'Name', value: name },
              { label: 'Unit', value: unit },
              { label: 'Initial Stock', value: `${currentStock} ${unit}` },
              { label: 'Min Threshold', value: `${minStock} ${unit}` },
              { label: 'Cost / Unit', value: `₹${costPerUnit}` },
            ],
          },
        });

        return {
          confirmation_required: true,
          action_id: pending.id,
          action_type: 'CREATE',
          preview: pending.preview_json,
          message: `Confirmation required to add ingredient "${name}" (${currentStock} ${unit}).`,
        };
      }

      case 'editIngredient': {
        const target = String(args?.ingredient_name_or_id || '').trim();
        if (!target) {
          throw new AIAgentError('VALIDATION_ERROR', 'Please provide the ingredient name or ID to edit.');
        }
        const current = await findIngredient(restaurantId, target);
        if (!current) {
          throw new AIAgentError('NOT_FOUND', `Could not find an active ingredient matching "${target}".`);
        }

        const updates: Record<string, any> = {};
        const fields: Array<{ label: string; value?: string; current?: string; proposed?: string }> = [];

        if (args?.name !== undefined) {
          updates.name = String(args.name).trim();
          fields.push({ label: 'Name', current: current.name, proposed: updates.name });
        }
        if (args?.unit !== undefined) {
          updates.unit = String(args.unit).trim();
          fields.push({ label: 'Unit', current: current.unit, proposed: updates.unit });
        }
        if (args?.min_stock !== undefined) {
          const minS = Number(args.min_stock);
          if (Number.isNaN(minS) || minS < 0) {
            throw new AIAgentError('VALIDATION_ERROR', 'min_stock must be non-negative.');
          }
          updates.min_stock = minS;
          fields.push({ label: 'Min Threshold', current: `${current.min_stock}`, proposed: `${minS}` });
        }
        if (args?.cost_per_unit !== undefined) {
          const cost = Number(args.cost_per_unit);
          if (Number.isNaN(cost) || cost < 0) {
            throw new AIAgentError('VALIDATION_ERROR', 'cost_per_unit must be non-negative.');
          }
          updates.cost_per_unit = cost;
          fields.push({ label: 'Cost / Unit', current: `₹${current.cost_per_unit}`, proposed: `₹${cost}` });
        }

        if (Object.keys(updates).length === 0) {
          throw new AIAgentError('VALIDATION_ERROR', 'Please specify at least one field to update.');
        }

        const pending = await AIConfirmationService.createPendingAction({
          restaurantId,
          userId,
          sessionId,
          toolName: 'editIngredient',
          actionType: 'UPDATE',
          args: { itemId: current.id, updates },
          preview: {
            title: `Edit Ingredient: ${current.name}`,
            recordName: current.name,
            fields,
          },
        });

        return {
          confirmation_required: true,
          action_id: pending.id,
          action_type: 'UPDATE',
          preview: pending.preview_json,
          message: `Confirmation required to update ingredient "${current.name}".`,
        };
      }

      case 'deleteIngredient': {
        const target = String(args?.ingredient_name_or_id || '').trim();
        if (!target) {
          throw new AIAgentError('VALIDATION_ERROR', 'Please provide the ingredient name or ID to delete.');
        }
        const current = await findIngredient(restaurantId, target);
        if (!current) {
          throw new AIAgentError('NOT_FOUND', `Could not find an active ingredient matching "${target}".`);
        }

        const pending = await AIConfirmationService.createPendingAction({
          restaurantId,
          userId,
          sessionId,
          toolName: 'deleteIngredient',
          actionType: 'DELETE',
          args: { itemId: current.id },
          preview: {
            title: `Delete Ingredient: ${current.name}`,
            recordName: current.name,
            fields: [
              { label: 'Ingredient', value: current.name },
              { label: 'Current Stock', value: `${current.current_stock} ${current.unit}` },
            ],
          },
        });

        return {
          confirmation_required: true,
          action_id: pending.id,
          action_type: 'DELETE',
          preview: pending.preview_json,
          message: `Confirmation required to delete ingredient "${current.name}".`,
        };
      }

      case 'logWastage': {
        const target = String(args?.ingredient_name_or_id || '').trim();
        const qty = Number(args?.quantity);
        const reason = String(args?.reason || '').trim();
        if (!target || Number.isNaN(qty) || qty <= 0 || !reason) {
          throw new AIAgentError('VALIDATION_ERROR', 'Ingredient, positive wastage quantity, and reason are required.');
        }
        const current = await findIngredient(restaurantId, target);
        if (!current) {
          throw new AIAgentError('NOT_FOUND', `Could not find an active ingredient matching "${target}".`);
        }

        const pending = await AIConfirmationService.createPendingAction({
          restaurantId,
          userId,
          sessionId,
          toolName: 'logWastage',
          actionType: 'UPDATE',
          args: { itemId: current.id, quantity: qty, reason },
          preview: {
            title: `Log Wastage: ${current.name}`,
            recordName: current.name,
            fields: [
              { label: 'Ingredient', value: current.name },
              { label: 'Wasted Quantity', value: `${qty} ${current.unit}` },
              { label: 'Reason', value: reason },
            ],
          },
        });

        return {
          confirmation_required: true,
          action_id: pending.id,
          action_type: 'UPDATE',
          preview: pending.preview_json,
          message: `Confirmation required to log wastage of ${qty} ${current.unit} for "${current.name}".`,
        };
      }

      default:
        throw new Error(`Tool function "${functionName}" is not handled by InventoryAIModule.`);
    }
  }
}
