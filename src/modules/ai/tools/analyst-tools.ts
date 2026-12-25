import { tool, type ToolSet } from 'ai';
import { z } from 'zod';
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
import {
  getInventorySummary,
  listLowStockIngredients,
  findIngredient,
  updateIngredientStock,
} from '@/modules/inventory/inventory.service';
import { ProductsService } from '@/modules/products/products.service';
import { OrdersService } from '@/modules/orders/orders.service';
import { FinanceService } from '@/modules/finance/finance.service';
import { TablesService } from '@/modules/tables/tables.service';
import { createCategory, deleteCategory, getCategories, pool } from '@/lib/db';
import { searchRestaurantKnowledge } from '../services/knowledge.service';
import { getHolidays, getWeatherTool } from '../services/external.service';
import { OperationsAnalyticsService } from '../services/operations-analytics.service';
import { getRestaurantContext } from '../services/restaurant-context.service';
import {
  AIAccessControlService,
  type RestaurantAccessProfile,
} from '../security/ai-access-control.service';

export const MUTATING_TOOL_NAMES = new Set([
  'createProduct',
  'updateProduct',
  'deleteProduct',
  'createCategory',
  'deleteCategory',
  'updateIngredientStock',
  'createExpense',
  'deleteExpense',
]);

const dateRangeSchema = z.object({
  date_from: z.string().optional().describe('Start date in YYYY-MM-DD format'),
  date_to: z.string().optional().describe('End date in YYYY-MM-DD format'),
});

/**
 * Builds the authorized, Zod-typed Vercel AI SDK toolset and approval map
 * for a specific restaurant + user session.
 */
export function buildAuthorizedAnalystTools(params: {
  restaurantId: string;
  userId?: string;
  profile: RestaurantAccessProfile;
}): {
  tools: ToolSet;
  toolApproval: Record<string, 'user-approval'>;
} {
  const { restaurantId, userId = 'admin', profile } = params;

  const allTools: Record<string, any> = {
    // ── Sales & Analytics ───────────────────────────────────────────────────
    getSalesSummary: tool({
      description:
        'Returns gross & paid revenue, order counts, subtotal, GST, AOV, cancellation rate, and payment method breakdown.',
      inputSchema: dateRangeSchema,
      execute: async (args) => getSalesSummary(restaurantId, args),
    }),

    getSalesTrend: tool({
      description: 'Returns daily, weekly, or monthly sales trend, order counts, and revenue breakdown.',
      inputSchema: z.object({
        period: z.enum(['daily', 'weekly', 'monthly']).optional().default('daily'),
        date_from: z.string().optional().describe('YYYY-MM-DD start date'),
        date_to: z.string().optional().describe('YYYY-MM-DD end date'),
      }),
      execute: async (args) => getSalesTrend(restaurantId, args),
    }),

    getHourlySales: tool({
      description: 'Returns hourly sales and order counts (0-23) for peak rush hour analysis.',
      inputSchema: dateRangeSchema,
      execute: async (args) => getHourlySales(restaurantId, args),
    }),

    getTopProducts: tool({
      description: 'Returns highest performing products by quantity sold and revenue.',
      inputSchema: z.object({
        date_from: z.string().optional(),
        date_to: z.string().optional(),
        limit: z.number().int().min(1).max(50).optional().default(10),
      }),
      execute: async (args) => getTopProducts(restaurantId, args),
    }),

    getBottomProducts: tool({
      description: 'Returns lowest performing menu items or zero-sales items.',
      inputSchema: z.object({
        date_from: z.string().optional(),
        date_to: z.string().optional(),
        limit: z.number().int().min(1).max(50).optional().default(10),
      }),
      execute: async (args) => getBottomProducts(restaurantId, args),
    }),

    getCategoryPerformance: tool({
      description: 'Returns sales breakdown by menu section/category.',
      inputSchema: dateRangeSchema,
      execute: async (args) => getCategoryPerformance(restaurantId, args),
    }),

    getAverageOrderValue: tool({
      description: 'Returns Average Order Value (AOV) and revenue over a date range.',
      inputSchema: dateRangeSchema,
      execute: async (args) => getAverageOrderValue(restaurantId, args),
    }),

    getCancellationRate: tool({
      description: 'Returns cancellation stats, cancelled order count, percentage, and revenue lost.',
      inputSchema: dateRangeSchema,
      execute: async (args) => getCancellationRate(restaurantId, args),
    }),

    comparePeriods: tool({
      description: 'Compares revenue, order volume, and AOV between two date ranges with variance percentage.',
      inputSchema: z.object({
        period1_from: z.string().describe('Period 1 YYYY-MM-DD start'),
        period1_to: z.string().describe('Period 1 YYYY-MM-DD end'),
        period2_from: z.string().describe('Period 2 YYYY-MM-DD start'),
        period2_to: z.string().describe('Period 2 YYYY-MM-DD end'),
      }),
      execute: async (args) => comparePeriods(restaurantId, args),
    }),

    // ── Products & Categories ───────────────────────────────────────────────
    listProducts: tool({
      description: 'Lists menu products with optional category, status, or search filter.',
      inputSchema: z.object({
        category: z.string().optional(),
        status: z.enum(['AVAILABLE', 'LOW_STOCK', 'OUT_OF_STOCK']).optional(),
        search: z.string().optional(),
      }),
      execute: async (args) => {
        const products = await ProductsService.listProducts(restaurantId, args);
        return { total: products.length, products };
      },
    }),

    createProduct: tool({
      description: 'Creates a new menu product. Requires user approval before execution.',
      inputSchema: z.object({
        name: z.string().min(1),
        price: z.number().nonnegative(),
        category: z.string().optional().default('General'),
        counter: z.string().optional(),
        description: z.string().optional(),
        stock_quantity: z.number().nonnegative().optional().default(0),
        buffer_quantity: z.number().nonnegative().optional().default(5),
        status: z.enum(['AVAILABLE', 'LOW_STOCK', 'OUT_OF_STOCK']).optional(),
        is_active: z.boolean().optional().default(true),
      }),
      execute: async (args) => {
        const created = await ProductsService.createProduct(restaurantId, args);
        return { status: 'EXECUTED', action: 'createProduct', product: created };
      },
    }),

    updateProduct: tool({
      description: 'Updates an existing menu product (price, name, category, stock, status). Requires user approval.',
      inputSchema: z.object({
        product_name_or_id: z.string().min(1),
        name: z.string().optional(),
        description: z.string().optional(),
        price: z.number().nonnegative().optional(),
        category: z.string().optional(),
        counter: z.string().optional(),
        stock_quantity: z.number().nonnegative().optional(),
        stock_delta: z.number().optional(),
        buffer_quantity: z.number().nonnegative().optional(),
        status: z.enum(['AVAILABLE', 'LOW_STOCK', 'OUT_OF_STOCK']).optional(),
        is_active: z.boolean().optional(),
      }),
      execute: async (args) => {
        const current = await ProductsService.findProduct(restaurantId, args.product_name_or_id);
        if (!current) {
          return { error: `Could not find an active product matching "${args.product_name_or_id}".` };
        }
        const updates: Record<string, any> = {};
        if (args.name !== undefined) updates.name = args.name.trim();
        if (args.description !== undefined) updates.description = args.description.trim();
        if (args.price !== undefined) updates.price = args.price;
        if (args.category !== undefined) updates.category = args.category.trim();
        if (args.counter !== undefined) updates.counter = args.counter.trim();
        if (args.stock_quantity !== undefined) {
          updates.stock_quantity = args.stock_quantity;
        } else if (args.stock_delta !== undefined) {
          updates.stock_quantity = Math.max(0, current.stock_quantity + args.stock_delta);
        }
        if (args.buffer_quantity !== undefined) updates.buffer_quantity = args.buffer_quantity;
        if (args.status !== undefined) updates.status = args.status;
        if (args.is_active !== undefined) updates.is_active = args.is_active;

        const updated = await ProductsService.updateProduct(restaurantId, current.id, updates);
        return { status: 'EXECUTED', action: 'updateProduct', product: updated };
      },
    }),

    deleteProduct: tool({
      description: 'Deletes a menu product from the active menu. Requires user approval.',
      inputSchema: z.object({
        product_name_or_id: z.string().min(1),
      }),
      execute: async ({ product_name_or_id }) => {
        const current = await ProductsService.findProduct(restaurantId, product_name_or_id);
        if (!current) {
          return { error: `Could not find an active product matching "${product_name_or_id}".` };
        }
        const deleted = await ProductsService.deleteProduct(restaurantId, current.id);
        return { status: 'EXECUTED', action: 'deleteProduct', deletedProduct: current.name, result: deleted };
      },
    }),

    listCategories: tool({
      description: 'Lists all menu categories configured for this restaurant.',
      inputSchema: z.object({}),
      execute: async () => {
        const categories = await getCategories(restaurantId);
        return {
          total: categories.length,
          categories: categories.map((c: any) => ({
            id: c.id,
            name: c.name,
            sort_order: Number(c.sort_order ?? 0),
          })),
        };
      },
    }),

    createCategory: tool({
      description: 'Creates a new menu category. Requires user approval.',
      inputSchema: z.object({
        name: z.string().min(1),
      }),
      execute: async ({ name }) => {
        const created = await createCategory(name.trim(), restaurantId);
        return { status: 'EXECUTED', action: 'createCategory', category: created };
      },
    }),

    deleteCategory: tool({
      description: 'Deletes a menu category (products are reassigned to General). Requires user approval.',
      inputSchema: z.object({
        category_name_or_id: z.string().min(1),
      }),
      execute: async ({ category_name_or_id }) => {
        const categories = await getCategories(restaurantId);
        const match = categories.find(
          (c: any) =>
            c.id === category_name_or_id ||
            String(c.name || '').trim().toLowerCase() === category_name_or_id.trim().toLowerCase()
        );
        if (!match) {
          return { error: `Could not find a category matching "${category_name_or_id}".` };
        }
        const result = await deleteCategory(restaurantId, match.id);
        return { status: 'EXECUTED', action: 'deleteCategory', deletedCategory: match.name, result };
      },
    }),

    // ── Orders & Kitchen Timing ─────────────────────────────────────────────
    listOrders: tool({
      description: 'Lists recent or active orders filtered by status and date range.',
      inputSchema: z.object({
        status: z.enum(['PENDING', 'PREPARING', 'READY', 'COMPLETED', 'CANCELLED']).optional(),
        date_from: z.string().optional(),
        date_to: z.string().optional(),
        limit: z.number().int().min(1).max(100).optional().default(20),
      }),
      execute: async (args) => {
        const { currentBusinessDate } = await getRestaurantContext(restaurantId);
        const date_from = args.date_from || currentBusinessDate;
        const date_to = args.date_to || currentBusinessDate;
        const orders = await OrdersService.listOrders(restaurantId, {
          status: args.status,
          date_from,
          date_to,
          limit: args.limit,
        });
        return { date_from, date_to, total: orders.length, orders };
      },
    }),

    getOrderStatus: tool({
      description: 'Fetches live status and item breakdown for a specific order ID or ticket number.',
      inputSchema: z.object({
        order_id_or_ticket: z.string().min(1),
      }),
      execute: async ({ order_id_or_ticket }) => {
        const order = await OrdersService.getOrderStatus(restaurantId, order_id_or_ticket.trim());
        return order || { error: `Order "${order_id_or_ticket}" was not found.` };
      },
    }),

    getOrderAndKitchenTimingAnalytics: tool({
      description:
        'Analyzes kitchen prep efficiency, customer wait times, bottlenecks, and on-time vs delayed order metrics.',
      inputSchema: dateRangeSchema,
      execute: async (args) => OperationsAnalyticsService.getOrderAndKitchenTimingAnalytics(restaurantId, args),
    }),

    // ── Finance & Expenses ──────────────────────────────────────────────────
    getFinanceSummary: tool({
      description: 'Returns P&L summary: revenue, COGS, operating expenses, net profit, margin, and tax liability.',
      inputSchema: z.object({
        start_date: z.string().optional(),
        end_date: z.string().optional(),
      }),
      execute: async (args) => FinanceService.getSummary(restaurantId, args.start_date, args.end_date),
    }),

    listFinanceTransactions: tool({
      description: 'Lists ledger transactions (sales, purchases, petty cash, overheads).',
      inputSchema: z.object({
        start_date: z.string().optional(),
        end_date: z.string().optional(),
        entry_type: z.enum(['ALL', 'INCOME', 'EXPENSE']).optional().default('ALL'),
        category: z.string().optional(),
        payment_method: z.string().optional(),
        search: z.string().optional(),
        limit: z.number().int().min(1).max(100).optional().default(25),
      }),
      execute: async (args) =>
        FinanceService.getTransactions(restaurantId, {
          startDate: args.start_date,
          endDate: args.end_date,
          entryType: args.entry_type,
          category: args.category,
          paymentMethod: args.payment_method,
          search: args.search,
          limit: args.limit,
          page: 1,
        }),
    }),

    getTillReconciliation: tool({
      description: 'Returns cash till reconciliation for a business date and 7-day history.',
      inputSchema: z.object({
        business_date: z.string().optional().describe('YYYY-MM-DD date (defaults to today)'),
      }),
      execute: async (args) => {
        const businessDate = args.business_date || new Date().toISOString().split('T')[0];
        const [reconciliation, history] = await Promise.all([
          FinanceService.getTillReconciliation(restaurantId, businessDate),
          FinanceService.getTillHistory(restaurantId, 7),
        ]);
        return { business_date: businessDate, ...reconciliation, recent_history: history };
      },
    }),

    createExpense: tool({
      description: 'Records a manual operating or petty cash expense. Requires user approval.',
      inputSchema: z.object({
        category: z.string().optional().default('Operating Overhead'),
        amount: z.number().positive(),
        tax_amount: z.number().nonnegative().optional().default(0),
        payment_method: z.string().optional().default('UPI'),
        transaction_date: z.string().optional(),
        description: z.string().optional(),
        reference_number: z.string().optional(),
      }),
      execute: async (args) => {
        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId);
        const created = await FinanceService.createExpense({
          restaurantId,
          category: args.category,
          amount: args.amount,
          taxAmount: args.tax_amount,
          paymentMethod: args.payment_method.toUpperCase(),
          description: args.description || '',
          transactionDate: args.transaction_date || new Date().toISOString().split('T')[0],
          referenceNumber: args.reference_number,
          createdBy: isUuid ? userId : undefined,
        });
        return { status: 'EXECUTED', action: 'createExpense', expense: created };
      },
    }),

    deleteExpense: tool({
      description: 'Deletes a manual expense entry (petty cash / overhead) by transaction ID. Requires user approval.',
      inputSchema: z.object({
        transaction_id: z.string().min(1),
      }),
      execute: async ({ transaction_id }) => {
        const res = await pool.query(
          `SELECT id FROM finance_transactions
           WHERE id = $1 AND restaurant_id = $2 AND source IN ('PETTY_CASH', 'OVERHEAD', 'OTHER')
           LIMIT 1`,
          [transaction_id, restaurantId]
        );
        if (res.rows.length === 0) {
          return {
            error: `Could not find a deletable manual expense matching ID "${transaction_id}".`,
          };
        }
        const deleted = await FinanceService.deleteExpense(transaction_id, restaurantId);
        return { status: 'EXECUTED', action: 'deleteExpense', result: deleted };
      },
    }),

    // ── Inventory ───────────────────────────────────────────────────────────
    getInventorySummary: tool({
      description: 'Returns current inventory status, low-stock count, and out-of-stock ingredients.',
      inputSchema: z.object({}),
      execute: async () => getInventorySummary(restaurantId),
    }),

    listLowStockIngredients: tool({
      description: 'Lists raw ingredients currently below their reorder threshold.',
      inputSchema: z.object({}),
      execute: async () => listLowStockIngredients(restaurantId),
    }),

    updateIngredientStock: tool({
      description: 'Updates raw ingredient stock quantity. Requires user approval.',
      inputSchema: z.object({
        ingredient_name_or_id: z.string().min(1),
        new_quantity: z.number().nonnegative(),
      }),
      execute: async ({ ingredient_name_or_id, new_quantity }) => {
        const current = await findIngredient(restaurantId, ingredient_name_or_id);
        if (!current) {
          return { error: `Could not find an active ingredient matching "${ingredient_name_or_id}".` };
        }
        const updated = await updateIngredientStock(restaurantId, current.id, new_quantity);
        return {
          status: 'EXECUTED',
          action: 'updateIngredientStock',
          ingredient: current.name,
          previous_stock: current.current_stock,
          new_stock: new_quantity,
          unit: current.unit,
          result: updated,
        };
      },
    }),

    // ── Tables & Floor Performance ──────────────────────────────────────────
    getTableOccupancy: tool({
      description: 'Returns live dining table occupancy (occupied vs vacant tables).',
      inputSchema: dateRangeSchema,
      execute: async (args) => TablesService.getTableOccupancy(restaurantId, args),
    }),

    getTableTurnover: tool({
      description: 'Returns table turnover rates over a date range.',
      inputSchema: dateRangeSchema,
      execute: async (args) => TablesService.getTableTurnover(restaurantId, args),
    }),

    getAverageTableTurnTime: tool({
      description: 'Returns average dining duration / table turn time in minutes.',
      inputSchema: dateRangeSchema,
      execute: async (args) => TablesService.getAverageTableTurnTime(restaurantId, args),
    }),

    getTableUtilization: tool({
      description: 'Returns seat capacity and table utilization percentages.',
      inputSchema: dateRangeSchema,
      execute: async (args) => TablesService.getTableUtilization(restaurantId, args),
    }),

    getTableUsageByHour: tool({
      description: 'Returns hourly dining table usage across the day.',
      inputSchema: dateRangeSchema,
      execute: async (args) => TablesService.getTableUsageByHour(restaurantId, args),
    }),

    getTablePerformance: tool({
      description: 'Returns per-table revenue, orders, and turn performance.',
      inputSchema: dateRangeSchema,
      execute: async (args) => TablesService.getTablePerformance(restaurantId, args),
    }),

    getTopTablesByRevenue: tool({
      description: 'Returns highest revenue-generating dining tables.',
      inputSchema: dateRangeSchema,
      execute: async (args) => TablesService.getTopTablesByRevenue(restaurantId, args),
    }),

    getBottomTablesByRevenue: tool({
      description: 'Returns lowest revenue-generating dining tables.',
      inputSchema: dateRangeSchema,
      execute: async (args) => TablesService.getBottomTablesByRevenue(restaurantId, args),
    }),

    getTableCapacityPerformance: tool({
      description: 'Returns performance grouped by table seating capacity (2-top, 4-top, etc.).',
      inputSchema: dateRangeSchema,
      execute: async (args) => TablesService.getTableCapacityPerformance(restaurantId, args),
    }),

    getRevenuePerTableHour: tool({
      description: 'Returns RevPASH / revenue per table hour.',
      inputSchema: dateRangeSchema,
      execute: async (args) => TablesService.getRevenuePerTableHour(restaurantId, args),
    }),

    getTableOperationsInsights: tool({
      description: 'Returns combined operational insights for dining floor and table efficiency.',
      inputSchema: dateRangeSchema,
      execute: async (args) => OperationsAnalyticsService.getTableOperationsInsights(restaurantId, args),
    }),

    // ── Knowledge & External ────────────────────────────────────────────────
    searchRestaurantKnowledge: tool({
      description: 'Returns restaurant configuration, operating hours, active staff count, and menu categories.',
      inputSchema: z.object({
        query: z.string().optional(),
      }),
      execute: async (args) => searchRestaurantKnowledge(restaurantId, args),
    }),

    getHolidays: tool({
      description: 'Returns public, national, and state holidays within a date range.',
      inputSchema: z.object({
        startDate: z.string().optional().describe('YYYY-MM-DD start'),
        endDate: z.string().optional().describe('YYYY-MM-DD end'),
      }),
      execute: async (args) => getHolidays(restaurantId, args),
    }),

    getWeather: tool({
      description: 'Returns local weather forecast for the restaurant location.',
      inputSchema: z.object({
        startDate: z.string().optional().describe('YYYY-MM-DD start date'),
        endDate: z.string().optional().describe('YYYY-MM-DD end date'),
        includeHourly: z.boolean().optional().default(false),
      }),
      execute: async (args) => getWeatherTool(restaurantId, args),
    }),
  };

  const tools: ToolSet = {};
  const toolApproval: Record<string, 'user-approval'> = {};

  for (const [name, definition] of Object.entries(allTools)) {
    if (AIAccessControlService.isToolAuthorized(name, profile)) {
      tools[name] = definition;
      if (MUTATING_TOOL_NAMES.has(name)) {
        toolApproval[name] = 'user-approval';
      }
    }
  }

  return { tools, toolApproval };
}

