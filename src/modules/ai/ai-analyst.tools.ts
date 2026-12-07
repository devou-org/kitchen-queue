import {
  getSalesSummary,
  getSalesTrend,
  getHourlySales,
  getTopProducts,
  getBottomProducts,
  getCategoryPerformance,
  getAverageOrderValue,
  getCancellationRate,
  comparePeriods,
} from '@/modules/analytics/analytics.service';
import { getInventorySummary } from '@/modules/inventory/inventory.service';
import { TablesService } from '@/modules/tables/tables.service';
import { searchRestaurantKnowledge } from './services/knowledge.service';
import { getHolidays, getWeatherTool } from './services/external.service';

export type { DateFilter } from './services/restaurant-context.service';

export {
  getSalesSummary,
  getSalesTrend,
  getHourlySales,
  getTopProducts,
  getBottomProducts,
  getCategoryPerformance,
  getAverageOrderValue,
  getCancellationRate,
  comparePeriods,
  getInventorySummary,
  searchRestaurantKnowledge,
  getHolidays,
  getWeatherTool,
};

export const getTableOccupancy = TablesService.getTableOccupancy;
export const getTableTurnover = TablesService.getTableTurnover;
export const getAverageTableTurnTime = TablesService.getAverageTableTurnTime;
export const getTableUtilization = TablesService.getTableUtilization;
export const getTableUsageByHour = TablesService.getTableUsageByHour;
export const getTablePerformance = TablesService.getTablePerformance;
export const getTopTablesByRevenue = TablesService.getTopTablesByRevenue;
export const getBottomTablesByRevenue = TablesService.getBottomTablesByRevenue;
export const getTableCapacityPerformance = TablesService.getTableCapacityPerformance;
export const getRevenuePerTableHour = TablesService.getRevenuePerTableHour;

/**
 * Master dispatcher for tool calls invoked by Gemini Function Calling
 */
export async function executeAnalystToolCall(restaurantId: string, toolName: string, args: any = {}): Promise<any> {
  try {
    switch (toolName) {
      case 'getSalesSummary':
        return await getSalesSummary(restaurantId, args);
      case 'getSalesTrend':
        return await getSalesTrend(restaurantId, args);
      case 'getHourlySales':
        return await getHourlySales(restaurantId, args);
      case 'getTopProducts':
        return await getTopProducts(restaurantId, args);
      case 'getBottomProducts':
        return await getBottomProducts(restaurantId, args);
      case 'getCategoryPerformance':
        return await getCategoryPerformance(restaurantId, args);
      case 'getAverageOrderValue':
        return await getAverageOrderValue(restaurantId, args);
      case 'getCancellationRate':
        return await getCancellationRate(restaurantId, args);
      case 'comparePeriods':
        return await comparePeriods(restaurantId, args);
      case 'getInventorySummary':
        return await getInventorySummary(restaurantId);
      case 'searchRestaurantKnowledge':
        return await searchRestaurantKnowledge(restaurantId, args);
      case 'getHolidays':
        return await getHolidays(restaurantId, args);
      case 'getWeather':
        return await getWeatherTool(restaurantId, args);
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
      default:
        return { error: `Unknown tool function name: ${toolName}` };
    }
  } catch (err: any) {
    console.error(`Error executing analyst tool ${toolName}:`, err);
    return { error: err.message || `Failed to execute tool ${toolName}` };
  }
}
