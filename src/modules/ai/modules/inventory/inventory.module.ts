import { IAIModule, AIModuleName, AIExecutionContext, AIToolMetadata } from '../ai-module.interface';
import { INVENTORY_TOOLS_DECLARATIONS, INVENTORY_TOOL_METADATA } from './inventory.declarations';
import {
  getInventorySummary,
  listLowStockIngredients,
  findIngredient,
} from '@/modules/inventory/inventory.service';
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

      default:
        throw new Error(`Tool function "${functionName}" is not handled by InventoryAIModule.`);
    }
  }
}
