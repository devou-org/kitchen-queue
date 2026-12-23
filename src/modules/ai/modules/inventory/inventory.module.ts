import { IAIModule, AIModuleName, AIExecutionContext, AIToolMetadata } from '../ai-module.interface';
import { INVENTORY_TOOLS_DECLARATIONS, INVENTORY_TOOL_METADATA } from './inventory.declarations';
import { getInventorySummary, listLowStockIngredients } from '@/modules/inventory/inventory.service';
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

  async execute(functionName: string, _args: any, context: AIExecutionContext): Promise<any> {
    const { restaurantId } = context;

    switch (functionName) {
      case 'getInventorySummary':
        return await getInventorySummary(restaurantId);

      case 'listLowStockIngredients':
        return await listLowStockIngredients(restaurantId);

      case 'updateIngredientStock':
        throw new AIAgentError('FORBIDDEN', 'Mutating tools must be executed through approved tool calls.', undefined, 403);

      default:
        throw new Error(`Tool function "${functionName}" is not handled by InventoryAIModule.`);
    }
  }
}
