import { IAIModule, AIModuleName, AIExecutionContext, AIToolMetadata } from '../ai-module.interface';
import { ORDERS_TOOLS_DECLARATIONS, ORDERS_TOOL_METADATA } from './orders.declarations';
import { OrdersService } from '@/modules/orders/orders.service';
import { getRestaurantContext } from '../../services/restaurant-context.service';
import { OperationsAnalyticsService } from '../../services/operations-analytics.service';
import { AIAgentError } from '../../errors/ai-error-handler';

export class OrdersAIModule implements IAIModule {
  readonly name: AIModuleName = 'orders';
  readonly description = 'Live order lookup, order lifecycle timing (HH:MM), customer wait times, kitchen prep efficiency, bottlenecks, and on-time/delayed metrics.';

  getFunctionDeclarations(): any[] {
    return ORDERS_TOOLS_DECLARATIONS;
  }

  getToolMetadata(): Record<string, AIToolMetadata> {
    return ORDERS_TOOL_METADATA;
  }

  async execute(functionName: string, args: any, context: AIExecutionContext): Promise<any> {
    const { restaurantId } = context;

    switch (functionName) {
      case 'listOrders': {
        const { currentBusinessDate } = await getRestaurantContext(restaurantId);
        const dateFrom = args?.date_from || currentBusinessDate;
        const dateTo = args?.date_to || currentBusinessDate;
        const orders = await OrdersService.listOrders(restaurantId, {
          status: args?.status,
          date_from: dateFrom,
          date_to: dateTo,
          limit: args?.limit,
        });
        return { date_from: dateFrom, date_to: dateTo, total: orders.length, orders };
      }

      case 'getOrderStatus': {
        const target = String(args?.order_id_or_ticket || '').trim();
        if (!target) {
          throw new AIAgentError('VALIDATION_ERROR', 'Please provide an order ID or ticket number.');
        }
        const order = await OrdersService.getOrderStatus(restaurantId, target);
        if (!order) {
          throw new AIAgentError('NOT_FOUND', `Order "${target}" was not found in this restaurant.`);
        }
        return order;
      }

      case 'getOrderAndKitchenTimingAnalytics':
        return await OperationsAnalyticsService.getOrderAndKitchenTimingAnalytics(restaurantId, args || {});

      default:
        throw new Error(`Tool function "${functionName}" is not handled by OrdersAIModule.`);
    }
  }
}

