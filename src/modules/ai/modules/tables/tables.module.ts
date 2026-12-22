import { IAIModule, AIModuleName, AIExecutionContext, AIToolMetadata } from '../ai-module.interface';
import { TABLES_TOOLS_DECLARATIONS, TABLES_TOOL_METADATA } from './tables.declarations';
import { TablesService } from '@/modules/tables/tables.service';
import { OperationsAnalyticsService } from '../../services/operations-analytics.service';

export class TablesAIModule implements IAIModule {
  readonly name: AIModuleName = 'tables';
  readonly description = 'Dining table occupancy, turnover rate, turn times, seat capacity utilization, hourly table usage, and revenue per table hour.';

  getFunctionDeclarations(): any[] {
    return TABLES_TOOLS_DECLARATIONS;
  }

  getToolMetadata(): Record<string, AIToolMetadata> {
    return TABLES_TOOL_METADATA;
  }

  async execute(functionName: string, args: any, context: AIExecutionContext): Promise<any> {
    const { restaurantId } = context;

    switch (functionName) {
      case 'getTableOccupancy':
        return await TablesService.getTableOccupancy(restaurantId, args);
      case 'getTableTurnover':
        return await TablesService.getTableTurnover(restaurantId, args);
      case 'getAverageTableTurnTime':
        return await TablesService.getAverageTableTurnTime(restaurantId, args);
      case 'getTableUtilization':
        return await TablesService.getTableUtilization(restaurantId, args);
      case 'getTableUsageByHour':
        return await TablesService.getTableUsageByHour(restaurantId, args);
      case 'getTablePerformance':
        return await TablesService.getTablePerformance(restaurantId, args);
      case 'getTopTablesByRevenue':
        return await TablesService.getTopTablesByRevenue(restaurantId, args);
      case 'getBottomTablesByRevenue':
        return await TablesService.getBottomTablesByRevenue(restaurantId, args);
      case 'getTableCapacityPerformance':
        return await TablesService.getTableCapacityPerformance(restaurantId, args);
      case 'getRevenuePerTableHour':
        return await TablesService.getRevenuePerTableHour(restaurantId, args);
      case 'getTableOperationsInsights':
        return await OperationsAnalyticsService.getTableOperationsInsights(restaurantId, args || {});
      default:
        throw new Error(`Tool function "${functionName}" is not handled by TablesAIModule.`);
    }
  }
}
