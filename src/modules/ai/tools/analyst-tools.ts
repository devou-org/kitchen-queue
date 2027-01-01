import { tool, type ToolSet } from 'ai';
import { z } from 'zod';
import {
  getSalesSummary,
  getSalesTrend,
  getHourlySales,
  getTopProducts,
  getProductSales,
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
import {
  createCategory,
  deleteCategory,
  getCategories,
  updateCategorySequence,
  updateProductSequence,
  getLoyaltySettings,
  updateLoyaltySettings,
  getLoyaltyCustomersList,
  adjustCustomerPoints,
  getLoyaltyRewards,
  createLoyaltyReward,
  deleteLoyaltyReward,
  getLoyaltyTransactionsList,
  pool,
} from '@/lib/db';
import {
  getInventoryItems,
  createInventoryItem,
  updateInventoryItem,
  getRecipes,
  upsertRecipe,
  getSuppliers,
  createSupplier,
  updateSupplier,
  recordWastage,
  getPurchaseOrders,
  receivePurchaseStock,
  deletePurchaseOrder,
} from '@/lib/inventory';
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
  'reorderCategories',
  'reorderMenuItems',
  'updateIngredientStock',
  'createIngredient',
  'deleteIngredient',
  'createRecipe',
  'deleteRecipe',
  'createSupplier',
  'deleteSupplier',
  'recordWastage',
  'createPurchaseOrder',
  'deletePurchaseOrder',
  'updateRestaurantSettings',
  'createExpense',
  'deleteExpense',
  'adjustLoyaltyPoints',
  'createLoyaltyReward',
  'deleteLoyaltyReward',
  'updateLoyaltySettings',
]);

const dateRangeSchema = z.object({
  date_from: z
    .string()
    .optional()
    .describe('Start date in YYYY-MM-DD format. Defaults to 30 days ago if omitted.'),
  date_to: z
    .string()
    .optional()
    .describe('End date in YYYY-MM-DD format. Defaults to today if omitted.'),
});

function shiftYmd(ymd: string, deltaDays: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().split('T')[0];
}

async function resolveDateRange(
  restaurantId: string,
  args: { date_from?: string; date_to?: string }
): Promise<{ date_from: string; date_to: string }> {
  if (args.date_from && args.date_to) {
    return { date_from: args.date_from, date_to: args.date_to };
  }
  const { currentBusinessDate } = await getRestaurantContext(restaurantId);
  const date_to = args.date_to || currentBusinessDate;
  const date_from = args.date_from || shiftYmd(date_to, -29);
  return { date_from, date_to };
}

function withEmptyPeriodMessage<T extends Record<string, unknown>>(
  result: T,
  dateFrom: string,
  dateTo: string,
  isEmpty: boolean,
  noun = 'sales'
): T & { message?: string } {
  if (!isEmpty) return result;
  return {
    ...result,
    message: `No ${noun} between ${dateFrom} and ${dateTo}. Do not retry unless the user asks for another period.`,
  };
}

const productCreateItemSchema = z.object({
  name: z.string().min(1),
  price: z.number().nonnegative(),
  category: z.string().optional().default('General'),
  counter: z.string().optional(),
  description: z.string().optional(),
  stock_quantity: z.number().nonnegative().optional().default(0),
  buffer_quantity: z.number().nonnegative().optional().default(5),
  status: z.enum(['AVAILABLE', 'LOW_STOCK', 'OUT_OF_STOCK']).optional(),
  is_active: z.boolean().optional().default(true),
});

const productUpdateItemSchema = z.object({
  target_name: z.string().optional().describe('Current human-readable product name'),
  id: z.string().optional().describe('Optional ID only for disambiguating duplicate names'),
  product_name_or_id: z.string().optional(),
  name: z.string().optional().describe('New product name if renaming'),
  description: z.string().optional(),
  price: z.number().nonnegative().optional(),
  category: z.string().optional(),
  counter: z.string().optional(),
  stock_quantity: z.number().nonnegative().optional(),
  stock_delta: z.number().optional(),
  buffer_quantity: z.number().nonnegative().optional(),
  status: z.enum(['AVAILABLE', 'LOW_STOCK', 'OUT_OF_STOCK']).optional(),
  is_active: z.boolean().optional(),
});

const productDeleteItemSchema = z.object({
  name: z.string().min(1).describe('Human-readable product name'),
  category: z.string().optional(),
  price: z.number().optional(),
  id: z.string().optional().describe('Include only if multiple duplicates share this exact name'),
});

const categoryDeleteItemSchema = z.object({
  name: z.string().min(1).describe('Human-readable category name'),
  id: z.string().optional(),
});

const expenseDeleteItemSchema = z.object({
  category: z.string().min(1),
  amount: z.number(),
  transaction_date: z.string().optional(),
  description: z.string().optional(),
  id: z.string().min(1),
});

const ALLOWED_EXPENSE_CATEGORIES = [
  'Cost of Goods Sold (Raw Materials)',
  'Electricity & Utilities',
  'Staff Wages & Salaries',
  'Store Rent & Maintenance',
  'Repairs & Servicing',
  'Marketing & Promotions',
  'Packaging & Disposables',
  'Fuel & Transportation',
  'Cleaning & Hygiene',
  'Software & Subscriptions',
  'Miscellaneous Operating Expense',
] as const;

function normalizeExpenseCategory(category?: string, description?: string): string {
  const trimmed = category?.trim();
  if (trimmed) {
    const exact = ALLOWED_EXPENSE_CATEGORIES.find((c) => c.toLowerCase() === trimmed.toLowerCase());
    if (exact) return exact;
    const lower = trimmed.toLowerCase();
    if (
      lower.includes('cogs') ||
      lower.includes('raw material') ||
      lower.includes('inventory') ||
      lower.includes('ingredient') ||
      lower.includes('stock') ||
      lower.includes('food') ||
      lower.includes('purchase')
    ) {
      return 'Cost of Goods Sold (Raw Materials)';
    }
    if (lower.includes('electric') || lower.includes('utilit') || lower.includes('water') || lower.includes('gas')) {
      return 'Electricity & Utilities';
    }
    if (lower.includes('wage') || lower.includes('salary') || lower.includes('salaries') || lower.includes('staff')) {
      return 'Staff Wages & Salaries';
    }
    if (lower.includes('rent')) return 'Store Rent & Maintenance';
    if (lower.includes('repair') || lower.includes('servic')) return 'Repairs & Servicing';
    if (lower.includes('market') || lower.includes('promo') || lower.includes('ad')) return 'Marketing & Promotions';
    if (lower.includes('packag') || lower.includes('dispos')) return 'Packaging & Disposables';
    if (lower.includes('fuel') || lower.includes('transport') || lower.includes('delivery')) {
      return 'Fuel & Transportation';
    }
    if (lower.includes('clean') || lower.includes('hygiene')) return 'Cleaning & Hygiene';
    if (lower.includes('software') || lower.includes('subscrip') || lower.includes('saas')) {
      return 'Software & Subscriptions';
    }
  }
  const descLower = (description || '').toLowerCase();
  if (
    descLower.includes('inventory') ||
    descLower.includes('ingredient') ||
    descLower.includes('raw material') ||
    descLower.includes('stock') ||
    descLower.includes('purchase order')
  ) {
    return 'Cost of Goods Sold (Raw Materials)';
  }
  return 'Miscellaneous Operating Expense';
}

const expenseCreateItemSchema = z.object({
  category: z.enum(ALLOWED_EXPENSE_CATEGORIES).optional().describe('Use an exact standard category; use "Staff Wages & Salaries" for staff salaries/wages and "Cost of Goods Sold (Raw Materials)" for inventory/stock/ingredient expenses.'),
  amount: z.number().positive(),
  tax_amount: z.number().nonnegative().optional().default(0),
  payment_method: z.string().optional().default('UPI'),
  transaction_date: z.string().optional(),
  description: z.string().optional(),
  reference_number: z.string().optional(),
});

async function runBulkMutation<T, R>(
  entries: T[],
  action: string,
  worker: (entry: T) => Promise<R>
) {
  const succeeded: R[] = [];
  const failed: Array<{ entry: T; error: string }> = [];

  for (const entry of entries) {
    try {
      const res = await worker(entry);
      succeeded.push(res);
    } catch (err) {
      failed.push({
        entry,
        error: err instanceof Error ? err.message : 'Operation failed',
      });
    }
  }

  return {
    status: succeeded.length > 0 ? 'EXECUTED' : 'FAILED',
    action,
    bulk: entries.length > 1,
    count: succeeded.length,
    totalRequested: entries.length,
    results: succeeded,
    ...(failed.length > 0 ? { failed } : {}),
  };
}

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

  const allTools: ToolSet = {
    // ── Sales & Analytics ───────────────────────────────────────────────────
    getSalesSummary: tool({
      description:
        'Returns gross & paid revenue, order counts, subtotal, GST, AOV, cancellation rate, and payment method breakdown. Defaults to the last 30 days if date_from/date_to are omitted.',
      inputSchema: dateRangeSchema,
      execute: async (args) => {
        const range = await resolveDateRange(restaurantId, args);
        const res = await getSalesSummary(restaurantId, range);
        const isEmpty = Number((res as { total_orders?: number })?.total_orders ?? 0) === 0;
        return withEmptyPeriodMessage(res as Record<string, unknown>, range.date_from, range.date_to, isEmpty);
      },
    }),

    getSalesTrend: tool({
      description:
        'Returns daily, weekly, or monthly sales trend, order counts, and revenue breakdown. Defaults to the last 30 days if date_from/date_to are omitted.',
      inputSchema: z.object({
        period: z.enum(['daily', 'weekly', 'monthly']).optional().default('daily'),
        date_from: z.string().optional().describe('YYYY-MM-DD start date (defaults to 30 days ago)'),
        date_to: z.string().optional().describe('YYYY-MM-DD end date (defaults to today)'),
      }),
      execute: async (args) => {
        const range = await resolveDateRange(restaurantId, args);
        const res = await getSalesTrend(restaurantId, { ...args, ...range });
        const points = (res as { trend?: unknown[]; data?: unknown[] })?.trend ?? (res as { data?: unknown[] })?.data;
        const isEmpty = Array.isArray(points) && points.length === 0;
        return withEmptyPeriodMessage(res as Record<string, unknown>, range.date_from, range.date_to, isEmpty);
      },
    }),

    getHourlySales: tool({
      description:
        'Returns hourly sales and order counts (0-23) for peak rush hour analysis. Defaults to the last 30 days if date_from/date_to are omitted.',
      inputSchema: dateRangeSchema,
      execute: async (args) => {
        const range = await resolveDateRange(restaurantId, args);
        const res = await getHourlySales(restaurantId, range);
        const hours = (res as { hourly?: unknown[] })?.hourly;
        const isEmpty = Array.isArray(hours) && hours.length === 0;
        return withEmptyPeriodMessage(res as Record<string, unknown>, range.date_from, range.date_to, isEmpty);
      },
    }),

    getTopProducts: tool({
      description:
        'Returns top-N highest performing products by quantity sold and revenue (for leaderboards/charts). Defaults to the last 30 days if date_from/date_to are omitted. Never claim an item had 0 sales just because it is missing from this limited list — use getProductSales instead.',
      inputSchema: z.object({
        date_from: z.string().optional().describe('Start date YYYY-MM-DD (defaults to 30 days ago)'),
        date_to: z.string().optional().describe('End date YYYY-MM-DD (defaults to today)'),
        limit: z.number().int().min(1).max(50).optional().default(10),
      }),
      execute: async (args) => {
        const range = await resolveDateRange(restaurantId, args);
        const res = await getTopProducts(restaurantId, { ...args, ...range });
        const items = (res as { top_products?: unknown[] })?.top_products;
        const isEmpty = Array.isArray(items) && items.length === 0;
        return withEmptyPeriodMessage(res as Record<string, unknown>, range.date_from, range.date_to, isEmpty);
      },
    }),

    getProductSales: tool({
      description:
        'Returns sales quantities and revenue for ALL matching sold products with NO row limit. Use this whenever asked how many of a specific item or category sold (e.g., "how many burgers sold today?" or "did Zinger Burger sell?"). Defaults to paid non-cancelled orders; set include_unpaid: true to also count unpaid orders with a paid/unpaid breakdown.',
      inputSchema: z.object({
        date_from: z.string().optional().describe('Start date YYYY-MM-DD (defaults to today)'),
        date_to: z.string().optional().describe('End date YYYY-MM-DD (defaults to today)'),
        search: z.string().optional().describe('Case-insensitive substring match on product name (e.g. "burger", "zinger")'),
        category: z.string().optional().describe('Exact category name filter (case-insensitive)'),
        include_unpaid: z.boolean().optional().default(false).describe('Include unpaid non-cancelled orders with paid/unpaid breakdown'),
      }),
      execute: async (args) => {
        const { currentBusinessDate } = await getRestaurantContext(restaurantId);
        const date_from = args.date_from || currentBusinessDate;
        const date_to = args.date_to || currentBusinessDate;
        const res = await getProductSales(restaurantId, {
          date_from,
          date_to,
          search: args.search,
          category: args.category,
          include_unpaid: args.include_unpaid,
        });
        return withEmptyPeriodMessage(
          res as unknown as Record<string, unknown>,
          date_from,
          date_to,
          res.products.length === 0,
          'product sales'
        );
      },
    }),

    getBottomProducts: tool({
      description:
        'Returns lowest performing menu items or zero-sales items. Defaults to the last 30 days if date_from/date_to are omitted.',
      inputSchema: z.object({
        date_from: z.string().optional().describe('Start date YYYY-MM-DD (defaults to 30 days ago)'),
        date_to: z.string().optional().describe('End date YYYY-MM-DD (defaults to today)'),
        limit: z.number().int().min(1).max(50).optional().default(10),
      }),
      execute: async (args) => {
        const range = await resolveDateRange(restaurantId, args);
        const res = await getBottomProducts(restaurantId, { ...args, ...range });
        const items = (res as { items?: unknown[]; products?: unknown[] })?.items ?? (res as { products?: unknown[] })?.products;
        const isEmpty = Array.isArray(items) && items.length === 0;
        return withEmptyPeriodMessage(res as Record<string, unknown>, range.date_from, range.date_to, isEmpty);
      },
    }),

    getCategoryPerformance: tool({
      description:
        'Returns sales breakdown by menu section/category. Defaults to the last 30 days if date_from/date_to are omitted.',
      inputSchema: dateRangeSchema,
      execute: async (args) => {
        const range = await resolveDateRange(restaurantId, args);
        const res = await getCategoryPerformance(restaurantId, range);
        const cats = (res as { categories?: unknown[] })?.categories;
        const isEmpty = Array.isArray(cats) && cats.length === 0;
        return withEmptyPeriodMessage(res as Record<string, unknown>, range.date_from, range.date_to, isEmpty);
      },
    }),

    getAverageOrderValue: tool({
      description:
        'Returns Average Order Value (AOV) and revenue over a date range. Defaults to the last 30 days if date_from/date_to are omitted.',
      inputSchema: dateRangeSchema,
      execute: async (args) => {
        const range = await resolveDateRange(restaurantId, args);
        const res = await getAverageOrderValue(restaurantId, range);
        const isEmpty = Number((res as { total_orders?: number })?.total_orders ?? 0) === 0;
        return withEmptyPeriodMessage(res as Record<string, unknown>, range.date_from, range.date_to, isEmpty);
      },
    }),

    getCancellationRate: tool({
      description:
        'Returns cancellation stats, cancelled order count, percentage, and revenue lost. Defaults to the last 30 days if date_from/date_to are omitted.',
      inputSchema: dateRangeSchema,
      execute: async (args) => {
        const range = await resolveDateRange(restaurantId, args);
        const res = await getCancellationRate(restaurantId, range);
        const isEmpty = Number((res as { total_orders?: number })?.total_orders ?? 0) === 0;
        return withEmptyPeriodMessage(res as Record<string, unknown>, range.date_from, range.date_to, isEmpty, 'orders');
      },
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
      description:
        'Creates one or multiple menu products (use `items` array for >1 entries). Newly created items always start with stock_quantity 0 and status OUT_OF_STOCK; use updateProduct afterward if stock quantity needs to be set. Requires user approval before execution.',
      inputSchema: z.object({
        items: z.array(productCreateItemSchema).optional().describe('Bulk create multiple products in one approval'),
        name: z.string().optional(),
        price: z.number().nonnegative().optional(),
        category: z.string().optional().default('General'),
        counter: z.string().optional(),
        description: z.string().optional(),
        stock_quantity: z.number().nonnegative().optional().default(0),
        buffer_quantity: z.number().nonnegative().optional().default(5),
        status: z.enum(['AVAILABLE', 'LOW_STOCK', 'OUT_OF_STOCK']).optional(),
        is_active: z.boolean().optional().default(true),
      }),
      execute: async (args) => {
        const entries =
          args.items && args.items.length > 0
            ? args.items
            : args.name && args.price !== undefined
            ? [
                {
                  name: args.name,
                  price: args.price,
                  category: args.category,
                  counter: args.counter,
                  description: args.description,
                  stock_quantity: args.stock_quantity,
                  buffer_quantity: args.buffer_quantity,
                  status: args.status,
                  is_active: args.is_active,
                },
              ]
            : [];
        if (entries.length === 0) {
          return { error: 'Provide `items` array or `name` and `price`.' };
        }
        return runBulkMutation(entries, 'createProduct', (item) =>
          ProductsService.createProduct(restaurantId, {
            ...item,
            stock_quantity: 0,
            status: 'OUT_OF_STOCK',
          })
        );
      },
    }),

    updateProduct: tool({
      description:
        'Updates one or multiple menu products (use `items` array for >1 entries). Always include human-readable `target_name`; only add `id` if disambiguating duplicates. Requires user approval.',
      inputSchema: z.object({
        items: z.array(productUpdateItemSchema).optional().describe('Bulk update multiple products in one approval'),
        target_name: z.string().optional().describe('Current product name'),
        id: z.string().optional(),
        product_name_or_id: z.string().optional(),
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
        const singleTarget = args.target_name || args.product_name_or_id || args.id;
        const entries =
          args.items && args.items.length > 0
            ? args.items
            : singleTarget
            ? [
                {
                  target_name: args.target_name,
                  id: args.id,
                  product_name_or_id: args.product_name_or_id,
                  name: args.name,
                  description: args.description,
                  price: args.price,
                  category: args.category,
                  counter: args.counter,
                  stock_quantity: args.stock_quantity,
                  stock_delta: args.stock_delta,
                  buffer_quantity: args.buffer_quantity,
                  status: args.status,
                  is_active: args.is_active,
                },
              ]
            : [];
        if (entries.length === 0) {
          return { error: 'Provide `items` array or `target_name`.' };
        }
        return runBulkMutation(entries, 'updateProduct', async (item) => {
          const lookup = item.id || item.target_name || item.product_name_or_id || item.name || '';
          const current = await ProductsService.findProduct(restaurantId, lookup);
          if (!current) {
            throw new Error(`Could not find active product "${item.target_name || lookup}".`);
          }
          const updates: Record<string, unknown> = {};
          if (item.name !== undefined) updates.name = item.name.trim();
          if (item.description !== undefined) updates.description = item.description.trim();
          if (item.price !== undefined) updates.price = item.price;
          if (item.category !== undefined) updates.category = item.category.trim();
          if (item.counter !== undefined) updates.counter = item.counter.trim();
          if (item.stock_quantity !== undefined) {
            updates.stock_quantity = item.stock_quantity;
          } else if (item.stock_delta !== undefined) {
            updates.stock_quantity = Math.max(0, current.stock_quantity + item.stock_delta);
          }
          if (item.buffer_quantity !== undefined) updates.buffer_quantity = item.buffer_quantity;
          if (item.status !== undefined) {
            updates.status = item.status;
          } else if (updates.stock_quantity !== undefined || updates.buffer_quantity !== undefined) {
            const nextQty = Number(updates.stock_quantity ?? current.stock_quantity ?? 0);
            const nextBuffer = Number(updates.buffer_quantity ?? current.buffer_quantity ?? 5);
            updates.status = nextQty <= 0 ? 'OUT_OF_STOCK' : nextQty <= nextBuffer ? 'LOW_STOCK' : 'AVAILABLE';
          }
          if (item.is_active !== undefined) updates.is_active = item.is_active;

          return ProductsService.updateProduct(restaurantId, current.id, updates);
        });
      },
    }),

    deleteProduct: tool({
      description:
        'Deletes one or multiple menu products (use `items` array for >1 entries). Always include human-readable `name` (and `category`/`price` if available); only add `id` when removing a specific duplicate. Requires user approval.',
      inputSchema: z.object({
        items: z.array(productDeleteItemSchema).optional().describe('Bulk delete products with human-readable names'),
        name: z.string().optional().describe('Product name to delete'),
        category: z.string().optional(),
        price: z.number().optional(),
        id: z.string().optional(),
        product_names_or_ids: z.array(z.string().min(1)).optional(),
        product_name_or_id: z.string().optional(),
      }),
      execute: async (args) => {
        const entries: Array<{ name: string; id?: string }> =
          args.items && args.items.length > 0
            ? args.items
            : args.product_names_or_ids && args.product_names_or_ids.length > 0
            ? args.product_names_or_ids.map((s) => ({ name: s }))
            : args.name || args.product_name_or_id || args.id
            ? [{ name: args.name || args.product_name_or_id || args.id || '', id: args.id }]
            : [];
        if (entries.length === 0) {
          return { error: 'Provide `items` array or `name`.' };
        }
        return runBulkMutation(entries, 'deleteProduct', async (entry) => {
          const lookup = entry.id || entry.name;
          const current = await ProductsService.findProduct(restaurantId, lookup);
          if (!current) {
            throw new Error(`Could not find active product "${entry.name}".`);
          }
          const deleted = await ProductsService.deleteProduct(restaurantId, current.id);
          return { deletedProduct: current.name, category: current.category, price: current.price, result: deleted };
        });
      },
    }),

    listCategories: tool({
      description: 'Lists all menu categories configured for this restaurant.',
      inputSchema: z.object({}),
      execute: async () => {
        const categories = await getCategories(restaurantId);
        return {
          total: categories.length,
          categories: categories.map((c: { id?: string; name?: string; sort_order?: number }) => ({
            id: c.id,
            name: c.name,
            sort_order: Number(c.sort_order ?? 0),
          })),
        };
      },
    }),

    createCategory: tool({
      description:
        'Creates one or multiple menu categories (use `names` array for >1 entries). Requires user approval.',
      inputSchema: z.object({
        names: z.array(z.string().min(1)).optional().describe('Bulk create multiple categories'),
        name: z.string().optional(),
      }),
      execute: async ({ names, name }) => {
        const entries =
          names && names.length > 0 ? names : name ? [name] : [];
        if (entries.length === 0) {
          return { error: 'Provide `names` or `name`.' };
        }
        return runBulkMutation(entries, 'createCategory', (n) =>
          createCategory(n.trim(), restaurantId)
        );
      },
    }),

    deleteCategory: tool({
      description:
        'Deletes one or multiple menu categories (use `items` array for >1 entries). Always include category `name`. Requires user approval.',
      inputSchema: z.object({
        items: z.array(categoryDeleteItemSchema).optional().describe('Bulk delete categories by name'),
        name: z.string().optional(),
        id: z.string().optional(),
        category_names_or_ids: z.array(z.string().min(1)).optional(),
        category_name_or_id: z.string().optional(),
      }),
      execute: async (args) => {
        const entries: Array<{ name: string; id?: string }> =
          args.items && args.items.length > 0
            ? args.items
            : args.category_names_or_ids && args.category_names_or_ids.length > 0
            ? args.category_names_or_ids.map((s) => ({ name: s }))
            : args.name || args.category_name_or_id || args.id
            ? [{ name: args.name || args.category_name_or_id || args.id || '', id: args.id }]
            : [];
        if (entries.length === 0) {
          return { error: 'Provide `items` array or `name`.' };
        }
        const categories = await getCategories(restaurantId);
        return runBulkMutation(entries, 'deleteCategory', async (entry) => {
          const match = categories.find(
            (c: { id?: string; name?: string }) =>
              (entry.id && c.id === entry.id) ||
              c.id === entry.name ||
              String(c.name || '').trim().toLowerCase() === entry.name.trim().toLowerCase()
          );
          if (!match) {
            throw new Error(`Could not find category "${entry.name}".`);
          }
          const result = await deleteCategory(restaurantId, match.id);
          return { deletedCategory: match.name, result };
        });
      },
    }),

    reorderCategories: tool({
      description:
        'Reorders menu categories for the Customer Menu and POS (pass `ordered_categories` array of category names from first to last). Requires user approval.',
      inputSchema: z.object({
        ordered_categories: z
          .array(z.string().min(1))
          .min(1)
          .describe('Ordered list of category names from first (#1) to last'),
      }),
      execute: async ({ ordered_categories }) => {
        const existing = await getCategories(restaurantId);
        const byLower = new Map<string, { id: string; name: string }>();
        for (const c of existing) {
          byLower.set(String(c.name || '').trim().toLowerCase(), { id: c.id, name: c.name });
        }
        const orderedIds: string[] = [];
        const matchedNames: string[] = [];
        const seen = new Set<string>();
        for (const name of ordered_categories) {
          const match = byLower.get(name.trim().toLowerCase());
          if (match && !seen.has(match.id)) {
            orderedIds.push(match.id);
            matchedNames.push(match.name);
            seen.add(match.id);
          }
        }
        for (const c of existing) {
          if (!seen.has(c.id)) orderedIds.push(c.id);
        }
        if (orderedIds.length === 0) {
          return { error: 'No matching categories found to reorder.' };
        }
        const res = await updateCategorySequence(restaurantId, orderedIds);
        if (!res.success) {
          return { error: res.error || 'Failed to reorder categories.' };
        }
        return {
          status: 'EXECUTED',
          action: 'reorderCategories',
          bulk: true,
          count: matchedNames.length,
          totalRequested: ordered_categories.length,
          ordered: matchedNames,
        };
      },
    }),

    reorderMenuItems: tool({
      description:
        'Reorders menu items/products for the Customer Menu and POS (pass `ordered_items` array of product names from first to last). Requires user approval.',
      inputSchema: z.object({
        ordered_items: z
          .array(z.string().min(1))
          .min(1)
          .describe('Ordered list of menu item names from first (#1) to last'),
      }),
      execute: async ({ ordered_items }) => {
        const existing = await ProductsService.listProducts(restaurantId, { active_only: true });
        const byLower = new Map<string, { id: string; name: string }>();
        for (const p of existing) {
          byLower.set(String(p.name || '').trim().toLowerCase(), { id: p.id, name: p.name });
        }
        const orderedIds: string[] = [];
        const matchedNames: string[] = [];
        const seen = new Set<string>();
        for (const name of ordered_items) {
          const match = byLower.get(name.trim().toLowerCase());
          if (match && !seen.has(match.id)) {
            orderedIds.push(match.id);
            matchedNames.push(match.name);
            seen.add(match.id);
          }
        }
        for (const p of existing) {
          if (!seen.has(p.id)) orderedIds.push(p.id);
        }
        if (orderedIds.length === 0) {
          return { error: 'No matching menu items found to reorder.' };
        }
        const res = await updateProductSequence(restaurantId, orderedIds);
        if (!res.success) {
          return { error: res.error || 'Failed to reorder menu items.' };
        }
        return {
          status: 'EXECUTED',
          action: 'reorderMenuItems',
          bulk: true,
          count: matchedNames.length,
          totalRequested: ordered_items.length,
          ordered: matchedNames,
        };
      },
    }),

    // ── Orders & Kitchen Timing ─────────────────────────────────────────────
    listOrders: tool({
      description:
        'Lists recent or active orders filtered by status, order_type (DINE_IN, TAKEAWAY, DELIVERY), order_source (POS, SELF_ORDER), staff_name, date range, customer_name, and/or phone. Always pass customer_name, phone, or staff_name directly instead of inspecting every order one by one. Defaults to today (or last 30 days when searching by customer_name/phone/staff_name). Note: historical orders created before order_source tracking may have order_source = null (staff-created ones still resolve to POS).',
      inputSchema: z.object({
        status: z.enum(['PENDING', 'PREPARING', 'READY', 'COMPLETED', 'CANCELLED']).optional(),
        order_type: z.enum(['DINE_IN', 'TAKEAWAY', 'DELIVERY']).optional().describe('Filter by fulfillment type'),
        order_source: z.enum(['POS', 'SELF_ORDER']).optional().describe('Filter by ordering channel: POS (staff/admin) or SELF_ORDER (customer QR/online)'),
        staff_name: z.string().optional().describe('Case-insensitive substring match on the staff member who created the order'),
        date_from: z.string().optional().describe('Start date YYYY-MM-DD'),
        date_to: z.string().optional().describe('End date YYYY-MM-DD'),
        customer_name: z.string().optional().describe('Case-insensitive substring match on customer name'),
        phone: z.string().optional().describe('Customer phone number (digits matched flexibly)'),
        limit: z.number().int().min(1).max(100).optional().default(20),
      }),
      execute: async (args) => {
        const hasSearchFilter = Boolean(
          args.customer_name?.trim() || args.phone?.trim() || args.staff_name?.trim()
        );
        let date_from: string;
        let date_to: string;
        if (hasSearchFilter && (!args.date_from || !args.date_to)) {
          const range = await resolveDateRange(restaurantId, args);
          date_from = range.date_from;
          date_to = range.date_to;
        } else {
          const { currentBusinessDate } = await getRestaurantContext(restaurantId);
          date_from = args.date_from || currentBusinessDate;
          date_to = args.date_to || currentBusinessDate;
        }
        const orders = await OrdersService.listOrders(restaurantId, {
          status: args.status,
          order_type: args.order_type,
          order_source: args.order_source,
          staff_name: args.staff_name,
          date_from,
          date_to,
          customer_name: args.customer_name,
          phone: args.phone,
          limit: args.limit,
        });
        return { date_from, date_to, total: orders.length, orders };
      },
    }),

    getOrderStatus: tool({
      description: 'Fetches live status for a specific order ID or ticket number. Use getOrderDetails when line items, variants, customizations, or notes are needed.',
      inputSchema: z.object({
        order_id_or_ticket: z.string().min(1),
      }),
      execute: async ({ order_id_or_ticket }) => {
        const order = await OrdersService.getOrderStatus(restaurantId, order_id_or_ticket.trim());
        return order || { error: `Order "${order_id_or_ticket}" was not found.` };
      },
    }),

    getOrderDetails: tool({
      description:
        'Fetches full order details including all line items, variants, customizations, notes, subtotal/discount/total, payment status, and lifecycle timestamps for a specific order ID or ticket number.',
      inputSchema: z.object({
        order_id_or_ticket: z.string().min(1).describe('Order UUID or ticket number (e.g. "42" or "#42")'),
      }),
      execute: async ({ order_id_or_ticket }) => {
        const order = await OrdersService.getOrderDetailsWithItems(restaurantId, order_id_or_ticket.trim());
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
      description:
        'Records one or multiple manual operating or petty cash expenses (use `items` array for >1 entries). Always use one of the exact standard expense categories (e.g., "Staff Wages & Salaries" for staff salaries). Do NOT call this for a Purchase Order created with payment_status PAID (that expense is already logged automatically under "Cost of Goods Sold (Raw Materials)"). Requires user approval.',
      inputSchema: z.object({
        items: z.array(expenseCreateItemSchema).optional().describe('Bulk record multiple expenses'),
        category: z.enum(ALLOWED_EXPENSE_CATEGORIES).optional().describe('Use an exact standard category; use "Staff Wages & Salaries" for staff salaries/wages and "Cost of Goods Sold (Raw Materials)" for inventory/stock/ingredient expenses.'),
        amount: z.number().positive().optional(),
        tax_amount: z.number().nonnegative().optional().default(0),
        payment_method: z.string().optional().default('UPI'),
        transaction_date: z.string().optional(),
        description: z.string().optional(),
        reference_number: z.string().optional(),
      }),
      execute: async (args) => {
        const entries =
          args.items && args.items.length > 0
            ? args.items
            : args.amount !== undefined
            ? [
                {
                  category: args.category,
                  amount: args.amount,
                  tax_amount: args.tax_amount,
                  payment_method: args.payment_method,
                  transaction_date: args.transaction_date,
                  description: args.description,
                  reference_number: args.reference_number,
                },
              ]
            : [];
        if (entries.length === 0) {
          return { error: 'Provide `items` array or `amount`.' };
        }
        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId);
        return runBulkMutation(entries, 'createExpense', (item) =>
          FinanceService.createExpense({
            restaurantId,
            category: normalizeExpenseCategory(item.category, item.description),
            amount: item.amount,
            taxAmount: item.tax_amount ?? 0,
            paymentMethod: (item.payment_method || 'UPI').toUpperCase(),
            description: item.description || '',
            transactionDate: item.transaction_date || new Date().toISOString().split('T')[0],
            referenceNumber: item.reference_number,
            createdBy: isUuid ? userId : undefined,
          })
        );
      },
    }),

    deleteExpense: tool({
      description:
        'Deletes one or multiple manual expense entries (use `items` array for >1 entries). Always include `category`, `amount`, and `id` so the preview shows readable details. Requires user approval.',
      inputSchema: z.object({
        items: z.array(expenseDeleteItemSchema).optional().describe('Bulk delete manual expenses with readable details'),
        category: z.string().optional(),
        amount: z.number().optional(),
        transaction_date: z.string().optional(),
        description: z.string().optional(),
        id: z.string().optional(),
        transaction_ids: z.array(z.string().min(1)).optional(),
        transaction_id: z.string().optional(),
      }),
      execute: async (args) => {
        const entries: Array<{ id: string }> =
          args.items && args.items.length > 0
            ? args.items
            : args.transaction_ids && args.transaction_ids.length > 0
            ? args.transaction_ids.map((id) => ({ id }))
            : args.id || args.transaction_id
            ? [{ id: args.id || args.transaction_id || '' }]
            : [];
        if (entries.length === 0) {
          return { error: 'Provide `items` array or `id`.' };
        }
        return runBulkMutation(entries, 'deleteExpense', async ({ id: txId }) => {
          const res = await pool.query(
            `SELECT id FROM finance_transactions
             WHERE id = $1 AND restaurant_id = $2 AND source IN ('PETTY_CASH', 'OVERHEAD', 'OTHER')
             LIMIT 1`,
            [txId, restaurantId]
          );
          if (res.rows.length === 0) {
            throw new Error(`Could not find deletable manual expense.`);
          }
          return FinanceService.deleteExpense(txId, restaurantId);
        });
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
      description:
        'Updates stock quantity for one or multiple raw ingredients (use `items` array for >1 entries). Always pass ingredient `name`. Requires user approval.',
      inputSchema: z.object({
        items: z
          .array(
            z.object({
              name: z.string().optional().describe('Human-readable ingredient name'),
              ingredient_name_or_id: z.string().optional(),
              id: z.string().optional(),
              new_quantity: z.number().nonnegative(),
              unit: z.string().optional(),
            })
          )
          .optional()
          .describe('Bulk update multiple ingredient stock levels'),
        name: z.string().optional(),
        ingredient_name_or_id: z.string().optional(),
        id: z.string().optional(),
        new_quantity: z.number().nonnegative().optional(),
        unit: z.string().optional(),
      }),
      execute: async ({ items, name, ingredient_name_or_id, id, new_quantity }) => {
        const singleName = name || ingredient_name_or_id || id;
        const entries =
          items && items.length > 0
            ? items
            : singleName && new_quantity !== undefined
            ? [{ name, ingredient_name_or_id, id, new_quantity }]
            : [];
        if (entries.length === 0) {
          return { error: 'Provide `items` array or `name` and `new_quantity`.' };
        }
        return runBulkMutation(entries, 'updateIngredientStock', async (entry) => {
          const lookup = entry.id || entry.name || entry.ingredient_name_or_id || '';
          const current = await findIngredient(restaurantId, lookup);
          if (!current) {
            throw new Error(`Could not find active ingredient "${entry.name || lookup}".`);
          }
          const updated = await updateIngredientStock(restaurantId, current.id, entry.new_quantity);
          return {
            ingredient: current.name,
            previous_stock: current.current_stock,
            new_stock: entry.new_quantity,
            unit: current.unit,
            result: updated,
          };
        });
      },
    }),

    listIngredients: tool({
      description: 'Lists active raw inventory ingredients with current stock, unit, and cost per unit.',
      inputSchema: z.object({
        search: z.string().optional(),
      }),
      execute: async ({ search }) => {
        const items = await getInventoryItems(restaurantId, { is_active: true, search });
        return {
          total: items.length,
          ingredients: items.map((i) => ({
            name: i.name,
            unit: i.unit,
            current_stock: Number(i.current_stock),
            min_stock: Number(i.min_stock),
            cost_per_unit: Number(i.cost_per_unit),
            category: i.category_name || 'Uncategorized',
          })),
        };
      },
    }),

    createIngredient: tool({
      description:
        'Creates one or multiple raw inventory ingredients (use `items` array for >1 entries). Requires user approval.',
      inputSchema: z.object({
        items: z
          .array(
            z.object({
              name: z.string().min(1),
              unit: z.string().optional().default('kg'),
              current_stock: z.number().nonnegative().optional().default(0),
              min_stock: z.number().nonnegative().optional().default(0),
              max_stock: z.number().nonnegative().optional(),
              cost_per_unit: z.number().nonnegative().optional().default(0),
              storage_location: z.string().optional(),
            })
          )
          .optional(),
        name: z.string().optional(),
        unit: z.string().optional().default('kg'),
        current_stock: z.number().nonnegative().optional().default(0),
        min_stock: z.number().nonnegative().optional().default(0),
        max_stock: z.number().nonnegative().optional(),
        cost_per_unit: z.number().nonnegative().optional().default(0),
        storage_location: z.string().optional(),
      }),
      execute: async (args) => {
        const entries =
          args.items && args.items.length > 0
            ? args.items
            : args.name
            ? [
                {
                  name: args.name,
                  unit: args.unit,
                  current_stock: args.current_stock,
                  min_stock: args.min_stock,
                  max_stock: args.max_stock,
                  cost_per_unit: args.cost_per_unit,
                  storage_location: args.storage_location,
                },
              ]
            : [];
        if (entries.length === 0) {
          return { error: 'Provide `items` array or ingredient `name`.' };
        }
        return runBulkMutation(entries, 'createIngredient', (item) =>
          createInventoryItem(restaurantId, {
            name: item.name,
            unit: item.unit || 'kg',
            current_stock: item.current_stock ?? 0,
            min_stock: item.min_stock ?? 0,
            max_stock: item.max_stock,
            cost_per_unit: item.cost_per_unit ?? 0,
            storage_location: item.storage_location,
          })
        );
      },
    }),

    deleteIngredient: tool({
      description:
        'Deactivates/deletes one or multiple raw inventory ingredients (use `items` array for >1 entries). Always pass ingredient `name`. Requires user approval.',
      inputSchema: z.object({
        items: z
          .array(
            z.object({
              name: z.string().min(1),
              unit: z.string().optional(),
              id: z.string().optional(),
            })
          )
          .optional(),
        name: z.string().optional(),
        id: z.string().optional(),
      }),
      execute: async (args) => {
        const entries =
          args.items && args.items.length > 0
            ? args.items
            : args.name || args.id
            ? [{ name: args.name || args.id || '', id: args.id }]
            : [];
        if (entries.length === 0) {
          return { error: 'Provide `items` array or ingredient `name`.' };
        }
        return runBulkMutation(entries, 'deleteIngredient', async (entry) => {
          const current = await findIngredient(restaurantId, entry.id || entry.name);
          if (!current) {
            throw new Error(`Could not find active ingredient "${entry.name}".`);
          }
          await updateInventoryItem(restaurantId, current.id, { is_active: false });
          return { deletedIngredient: current.name };
        });
      },
    }),

    listRecipes: tool({
      description: 'Lists configured menu product recipes (BOM) with ingredient quantities and total cost.',
      inputSchema: z.object({}),
      execute: async () => {
        const recipes = await getRecipes(restaurantId);
        return {
          total: recipes.length,
          recipes: recipes.map((r) => ({
            product_name: r.product_name,
            yield_servings: r.yield_servings,
            total_cost: r.total_cost,
            ingredients: (r.items || []).map((i) => ({
              ingredient_name: i.item_name,
              quantity: i.quantity,
              unit: i.unit,
            })),
          })),
        };
      },
    }),

    createRecipe: tool({
      description:
        'Creates or updates a recipe (Bill of Materials) linking a menu product to raw inventory ingredients (use `items` array for >1 recipes). Requires user approval.',
      inputSchema: z.object({
        items: z
          .array(
            z.object({
              product_name: z.string().min(1),
              instructions: z.string().optional(),
              yield_servings: z.number().positive().optional().default(1),
              ingredients: z
                .array(
                  z.object({
                    ingredient_name: z.string().min(1),
                    quantity: z.number().positive(),
                    unit: z.string().optional(),
                    notes: z.string().optional(),
                  })
                )
                .min(1),
            })
          )
          .optional(),
        product_name: z.string().optional(),
        instructions: z.string().optional(),
        yield_servings: z.number().positive().optional().default(1),
        ingredients: z
          .array(
            z.object({
              ingredient_name: z.string().min(1),
              quantity: z.number().positive(),
              unit: z.string().optional(),
              notes: z.string().optional(),
            })
          )
          .optional(),
      }),
      execute: async (args) => {
        const entries =
          args.items && args.items.length > 0
            ? args.items
            : args.product_name && args.ingredients && args.ingredients.length > 0
            ? [
                {
                  product_name: args.product_name,
                  instructions: args.instructions,
                  yield_servings: args.yield_servings,
                  ingredients: args.ingredients,
                },
              ]
            : [];
        if (entries.length === 0) {
          return { error: 'Provide `items` array or `product_name` with `ingredients`.' };
        }
        return runBulkMutation(entries, 'createRecipe', async (entry) => {
          const product = await ProductsService.findProduct(restaurantId, entry.product_name);
          if (!product) {
            throw new Error(`Could not find active menu product "${entry.product_name}".`);
          }
          const resolvedItems: Array<{ item_id: string; quantity: number; unit: string; notes?: string }> = [];
          for (const ing of entry.ingredients) {
            const foundIng = await findIngredient(restaurantId, ing.ingredient_name);
            if (!foundIng) {
              throw new Error(`Could not find active ingredient "${ing.ingredient_name}".`);
            }
            resolvedItems.push({
              item_id: foundIng.id,
              quantity: ing.quantity,
              unit: ing.unit || foundIng.unit || 'kg',
              notes: ing.notes,
            });
          }
          const saved = await upsertRecipe(restaurantId, {
            product_id: product.id,
            instructions: entry.instructions,
            yield_servings: entry.yield_servings ?? 1,
            items: resolvedItems,
          });
          return { product_name: product.name, total_cost: saved.total_cost, recipe: saved };
        });
      },
    }),

    deleteRecipe: tool({
      description:
        'Deletes one or multiple product recipes by `product_name` (use `items` array for >1 recipes). Requires user approval.',
      inputSchema: z.object({
        items: z.array(z.object({ product_name: z.string().min(1) })).optional(),
        product_name: z.string().optional(),
      }),
      execute: async (args) => {
        const entries =
          args.items && args.items.length > 0
            ? args.items
            : args.product_name
            ? [{ product_name: args.product_name }]
            : [];
        if (entries.length === 0) {
          return { error: 'Provide `items` array or `product_name`.' };
        }
        return runBulkMutation(entries, 'deleteRecipe', async ({ product_name }) => {
          const product = await ProductsService.findProduct(restaurantId, product_name);
          if (!product) {
            throw new Error(`Could not find active menu product "${product_name}".`);
          }
          const res = await pool.query(
            `DELETE FROM recipes WHERE restaurant_id = $1 AND product_id = $2 RETURNING id`,
            [restaurantId, product.id]
          );
          if (res.rows.length === 0) {
            throw new Error(`No recipe found for "${product.name}".`);
          }
          return { deletedRecipeFor: product.name };
        });
      },
    }),

    listSuppliers: tool({
      description: 'Lists active inventory suppliers.',
      inputSchema: z.object({}),
      execute: async () => {
        const suppliers = await getSuppliers(restaurantId);
        return {
          total: suppliers.length,
          suppliers: suppliers.map((s) => ({
            name: s.name,
            contact_person: s.contact_person || '',
            phone: s.phone || '',
            email: s.email || '',
            total_purchases: Number(s.total_purchases || 0),
            products_count: Number(s.products_count || 0),
            outstanding_balance: Number(s.outstanding_balance || 0),
          })),
        };
      },
    }),

    createSupplier: tool({
      description:
        'Creates one or multiple inventory suppliers (use `items` array for >1 suppliers). Requires user approval.',
      inputSchema: z.object({
        items: z
          .array(
            z.object({
              name: z.string().min(1),
              contact_person: z.string().optional(),
              phone: z.string().optional(),
              email: z.string().optional(),
              address: z.string().optional(),
              gst_number: z.string().optional(),
              outstanding_balance: z.number().nonnegative().optional().default(0),
            })
          )
          .optional(),
        name: z.string().optional(),
        contact_person: z.string().optional(),
        phone: z.string().optional(),
        email: z.string().optional(),
        address: z.string().optional(),
        gst_number: z.string().optional(),
        outstanding_balance: z.number().nonnegative().optional().default(0),
      }),
      execute: async (args) => {
        const entries =
          args.items && args.items.length > 0
            ? args.items
            : args.name
            ? [
                {
                  name: args.name,
                  contact_person: args.contact_person,
                  phone: args.phone,
                  email: args.email,
                  address: args.address,
                  gst_number: args.gst_number,
                  outstanding_balance: args.outstanding_balance,
                },
              ]
            : [];
        if (entries.length === 0) {
          return { error: 'Provide `items` array or supplier `name`.' };
        }
        return runBulkMutation(entries, 'createSupplier', (item) =>
          createSupplier(restaurantId, item)
        );
      },
    }),

    deleteSupplier: tool({
      description:
        'Deactivates/deletes one or multiple inventory suppliers by `name` (use `items` array for >1 suppliers). Requires user approval.',
      inputSchema: z.object({
        items: z.array(z.object({ name: z.string().min(1) })).optional(),
        name: z.string().optional(),
      }),
      execute: async (args) => {
        const entries =
          args.items && args.items.length > 0
            ? args.items
            : args.name
            ? [{ name: args.name }]
            : [];
        if (entries.length === 0) {
          return { error: 'Provide `items` array or supplier `name`.' };
        }
        const suppliers = await getSuppliers(restaurantId);
        return runBulkMutation(entries, 'deleteSupplier', async ({ name }) => {
          const match = suppliers.find(
            (s) => s.name.trim().toLowerCase() === name.trim().toLowerCase()
          );
          if (!match) {
            throw new Error(`Could not find active supplier "${name}".`);
          }
          await updateSupplier(restaurantId, match.id, { is_active: false });
          return { deletedSupplier: match.name };
        });
      },
    }),

    recordWastage: tool({
      description:
        'Records inventory wastage for one or multiple ingredients (use `items` array for >1 entries). Requires user approval.',
      inputSchema: z.object({
        items: z
          .array(
            z.object({
              ingredient_name: z.string().min(1),
              quantity: z.number().positive(),
              reason: z.string().min(1),
              notes: z.string().optional(),
            })
          )
          .optional(),
        ingredient_name: z.string().optional(),
        quantity: z.number().positive().optional(),
        reason: z.string().optional(),
        notes: z.string().optional(),
      }),
      execute: async (args) => {
        const entries =
          args.items && args.items.length > 0
            ? args.items
            : args.ingredient_name && args.quantity && args.reason
            ? [
                {
                  ingredient_name: args.ingredient_name,
                  quantity: args.quantity,
                  reason: args.reason,
                  notes: args.notes,
                },
              ]
            : [];
        if (entries.length === 0) {
          return { error: 'Provide `items` array or `ingredient_name`, `quantity`, and `reason`.' };
        }
        return runBulkMutation(entries, 'recordWastage', async (entry) => {
          const current = await findIngredient(restaurantId, entry.ingredient_name);
          if (!current) {
            throw new Error(`Could not find active ingredient "${entry.ingredient_name}".`);
          }
          return recordWastage(restaurantId, {
            item_id: current.id,
            quantity: entry.quantity,
            reason: entry.reason,
            notes: entry.notes,
          });
        });
      },
    }),

    createPurchaseOrder: tool({
      description:
        'Creates an inventory purchase order / receives stock with an optional supplier (links to supplier total purchases and updates outstanding balance if UNPAID). When payment_status is PAID, the expense is automatically logged under "Cost of Goods Sold (Raw Materials)" — do NOT call createExpense separately for it. Requires user approval.',
      inputSchema: z.object({
        supplier_name: z.string().optional().describe('Human-readable supplier name'),
        invoice_number: z.string().optional(),
        received_date: z.string().optional().describe('YYYY-MM-DD date received'),
        payment_status: z.enum(['PAID', 'PARTIAL', 'UNPAID']).optional().default('UNPAID'),
        notes: z.string().optional(),
        items: z
          .array(
            z.object({
              ingredient_name: z.string().min(1),
              quantity: z.number().positive(),
              unit: z.string().optional(),
              unit_price: z.number().nonnegative(),
              tax_rate: z.number().nonnegative().optional().default(0),
              batch_number: z.string().optional(),
              expiry_date: z.string().optional(),
            })
          )
          .min(1),
      }),
      execute: async (args) => {
        let supplierId: string | undefined;
        let matchedSupplierName: string | undefined;
        if (args.supplier_name?.trim()) {
          const suppliers = await getSuppliers(restaurantId);
          const match = suppliers.find(
            (s) => s.name.trim().toLowerCase() === args.supplier_name!.trim().toLowerCase()
          );
          if (!match) {
            return {
              status: 'FAILED',
              error: `Could not find supplier "${args.supplier_name}". Create the supplier first or check the supplier name.`,
            };
          }
          supplierId = match.id;
          matchedSupplierName = match.name;
        }

        const resolvedItems = [];
        for (const item of args.items) {
          const inv = await findIngredient(restaurantId, item.ingredient_name);
          if (!inv) {
            return {
              status: 'FAILED',
              error: `Could not find active ingredient "${item.ingredient_name}".`,
            };
          }
          resolvedItems.push({
            item_id: inv.id,
            quantity: item.quantity,
            unit: item.unit || inv.unit || 'kg',
            unit_price: item.unit_price,
            tax_rate: item.tax_rate ?? 0,
            batch_number: item.batch_number,
            expiry_date: item.expiry_date,
          });
        }

        const po = await receivePurchaseStock(restaurantId, {
          supplier_id: supplierId,
          invoice_number: args.invoice_number,
          received_date: args.received_date,
          payment_status: args.payment_status,
          notes: args.notes,
          items: resolvedItems,
        });

        const isPaid = po.payment_status === 'PAID';
        if (isPaid) {
          await FinanceService.recordPurchaseExpense(po.id);
        }

        return {
          status: 'EXECUTED',
          po_number: po.po_number,
          supplier_name: matchedSupplierName || 'Direct Vendor',
          total_amount: Number(po.total_amount),
          payment_status: po.payment_status,
          items_count: resolvedItems.length,
          expense_logged: isPaid,
          expense_category: isPaid ? 'Cost of Goods Sold (Raw Materials)' : null,
          note: isPaid
            ? 'Expense already logged automatically under "Cost of Goods Sold (Raw Materials)". Do not create a duplicate manual expense.'
            : 'Expense is not logged yet because payment_status is not PAID.',
        };
      },
    }),

    deletePurchaseOrder: tool({
      description:
        'Deletes one or multiple purchase orders by `po_number` and reverses their stock changes (use `items` array for >1 entries). Requires user approval.',
      inputSchema: z.object({
        items: z
          .array(
            z.object({
              po_number: z.string().min(1),
              supplier_name: z.string().optional(),
              total_amount: z.number().optional(),
            })
          )
          .optional(),
        po_number: z.string().optional(),
      }),
      execute: async (args) => {
        const entries =
          args.items && args.items.length > 0
            ? args.items
            : args.po_number
            ? [{ po_number: args.po_number }]
            : [];
        if (entries.length === 0) {
          return { error: 'Provide `items` array or `po_number`.' };
        }
        const pos = await getPurchaseOrders(restaurantId);
        return runBulkMutation(entries, 'deletePurchaseOrder', async ({ po_number }) => {
          const match = pos.find(
            (p) => String(p.po_number || '').trim().toLowerCase() === po_number.trim().toLowerCase()
          );
          if (!match) {
            throw new Error(`Could not find purchase order "${po_number}".`);
          }
          await deletePurchaseOrder(restaurantId, match.id);
          return { deletedPurchaseOrder: match.po_number };
        });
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

    // ── Knowledge, Settings (Non-Hardware) & External ───────────────────────
    getRestaurantSettings: tool({
      description:
        'Returns current restaurant Profile & Contact, Branding, Menu/Bill display, and Operating Hours (excludes hardware/printer settings).',
      inputSchema: z.object({}),
      execute: async () => {
        const res = await pool.query(
          `SELECT name, phone, address, country, country_code, state, state_code, district, city,
                  latitude, longitude, logo_url, primary_color, secondary_color,
                  menu_layout, menu_title, menu_description, bill_header_display, bill_footer_message,
                  timezone, opening_time, closing_time, rollover_time, is_service_active, service_message
           FROM restaurants WHERE id = $1 LIMIT 1`,
          [restaurantId]
        );
        const r = res.rows[0];
        if (!r) return { error: 'Restaurant not found.' };
        return {
          profile: {
            name: r.name,
            phone: r.phone || '',
            address: r.address || '',
            country: r.country || '',
            state: r.state || '',
            district: r.district || '',
            city: r.city || '',
            latitude: r.latitude != null ? Number(r.latitude) : null,
            longitude: r.longitude != null ? Number(r.longitude) : null,
          },
          branding: {
            logo_url: r.logo_url || '',
            primary_color: r.primary_color || '',
            secondary_color: r.secondary_color || '',
            menu_layout: r.menu_layout || '',
            menu_title: r.menu_title || '',
            menu_description: r.menu_description || '',
            bill_header_display: r.bill_header_display || 'BOTH',
            bill_footer_message: r.bill_footer_message || '',
          },
          operations: {
            timezone: r.timezone || 'Asia/Kolkata',
            opening_time: r.opening_time || null,
            closing_time: r.closing_time || null,
            rollover_time: r.rollover_time || null,
            is_service_active: Boolean(r.is_service_active),
            service_message: r.service_message || '',
          },
        };
      },
    }),

    updateRestaurantSettings: tool({
      description:
        'Updates restaurant Profile & Contact, Branding, Menu/Bill display, or Operating Hours & Service Status. Does NOT allow editing hardware, printers, KDS, or auto-print settings. Requires user approval.',
      inputSchema: z.object({
        // Profile & Contact
        name: z.string().min(1).optional(),
        phone: z.string().optional(),
        address: z.string().optional(),
        country: z.string().optional(),
        country_code: z.string().optional(),
        state: z.string().optional(),
        state_code: z.string().optional(),
        district: z.string().optional(),
        city: z.string().optional(),
        latitude: z.number().optional(),
        longitude: z.number().optional(),
        // Branding & Menu/Bill Display
        logo_url: z.string().optional(),
        primary_color: z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Must be a 6-digit hex color like #059669').optional(),
        secondary_color: z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Must be a 6-digit hex color like #FFFFFF').optional(),
        menu_layout: z.string().optional(),
        menu_title: z.string().optional(),
        menu_description: z.string().optional(),
        bill_header_display: z.enum(['BOTH', 'NAME', 'LOGO']).optional(),
        bill_footer_message: z.string().optional(),
        // Hours & Service Status
        timezone: z.string().optional(),
        opening_time: z.string().optional().describe('HH:MM or HH:MM:SS 24-hour time'),
        closing_time: z.string().optional().describe('HH:MM or HH:MM:SS 24-hour time'),
        rollover_time: z.string().optional().describe('HH:MM or HH:MM:SS 24-hour time'),
        is_service_active: z.boolean().optional(),
        service_message: z.string().optional(),
      }),
      execute: async (args) => {
        const allowedColumns: Array<{ key: keyof typeof args; col: string; transform?: (v: unknown) => unknown }> = [
          { key: 'name', col: 'name', transform: (v) => String(v).trim() },
          { key: 'phone', col: 'phone', transform: (v) => String(v).trim() || null },
          { key: 'address', col: 'address', transform: (v) => String(v).trim() || null },
          { key: 'country', col: 'country', transform: (v) => String(v).trim() || null },
          { key: 'country_code', col: 'country_code', transform: (v) => String(v).trim() || null },
          { key: 'state', col: 'state', transform: (v) => String(v).trim() || null },
          { key: 'state_code', col: 'state_code', transform: (v) => String(v).trim() || null },
          { key: 'district', col: 'district', transform: (v) => String(v).trim() || null },
          { key: 'city', col: 'city', transform: (v) => String(v).trim() || null },
          { key: 'latitude', col: 'latitude', transform: (v) => Number(v) },
          { key: 'longitude', col: 'longitude', transform: (v) => Number(v) },
          { key: 'logo_url', col: 'logo_url', transform: (v) => String(v).trim() || null },
          { key: 'primary_color', col: 'primary_color' },
          { key: 'secondary_color', col: 'secondary_color' },
          { key: 'menu_layout', col: 'menu_layout', transform: (v) => String(v).trim() || null },
          { key: 'menu_title', col: 'menu_title', transform: (v) => String(v).trim() || null },
          { key: 'menu_description', col: 'menu_description', transform: (v) => String(v).trim() || null },
          { key: 'bill_header_display', col: 'bill_header_display' },
          { key: 'bill_footer_message', col: 'bill_footer_message', transform: (v) => String(v).trim() || null },
          { key: 'timezone', col: 'timezone', transform: (v) => String(v).trim() },
          { key: 'opening_time', col: 'opening_time', transform: (v) => String(v).trim() },
          { key: 'closing_time', col: 'closing_time', transform: (v) => String(v).trim() },
          { key: 'rollover_time', col: 'rollover_time', transform: (v) => String(v).trim() },
          { key: 'is_service_active', col: 'is_service_active', transform: (v) => Boolean(v) },
          { key: 'service_message', col: 'service_message', transform: (v) => String(v).trim() || null },
        ];

        const setClauses: string[] = [];
        const values: unknown[] = [];
        const updatedFields: Record<string, unknown> = {};

        for (const item of allowedColumns) {
          const rawVal = args[item.key];
          if (rawVal !== undefined) {
            const val = item.transform ? item.transform(rawVal) : rawVal;
            values.push(val);
            setClauses.push(`${item.col} = $${values.length}`);
            updatedFields[item.key] = val;
          }
        }

        if (setClauses.length === 0) {
          return { error: 'No settings fields were provided to update.' };
        }

        values.push(restaurantId);
        await pool.query(
          `UPDATE restaurants SET ${setClauses.join(', ')}, updated_at = NOW() WHERE id = $${values.length}`,
          values
        );

        return {
          status: 'EXECUTED',
          action: 'updateRestaurantSettings',
          updated_fields: updatedFields,
        };
      },
    }),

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

    // ── Loyalty Program & Rewards ───────────────────────────────────────────
    getLoyaltyOverview: tool({
      description:
        'Returns loyalty program status, earning/redemption settings, enrolled customer count, active rewards count, and top members.',
      inputSchema: z.object({}),
      execute: async () => {
        const [settings, customersRes, rewardsRes] = await Promise.all([
          getLoyaltySettings(restaurantId),
          getLoyaltyCustomersList(restaurantId, '', 1, 10),
          getLoyaltyRewards(restaurantId, 1, 20),
        ]);
        return {
          is_enabled: Boolean(settings?.is_enabled),
          loyalty_mode: settings?.loyalty_mode || 'POINTS',
          points_earning_rate: Number(settings?.points_earning_rate ?? 0),
          points_redemption_rate_points: Number(settings?.points_redemption_rate_points ?? 0),
          points_redemption_rate_amount: Number(settings?.points_redemption_rate_amount ?? 0),
          min_order_amount: Number(settings?.min_order_amount ?? 0),
          total_members: Number(customersRes?.totalRecords ?? 0),
          active_rewards_count: Number(rewardsRes?.totalRecords ?? 0),
          top_customers: (customersRes?.customers || []).slice(0, 5).map((c: Record<string, unknown>) => ({
            name: c.customer_name || c.name || 'Guest',
            phone: c.customer_phone || c.phone || '',
            points_balance: Number(c.points_balance ?? 0),
            total_visits: Number(c.total_visits ?? 0),
          })),
        };
      },
    }),

    listLoyaltyCustomers: tool({
      description: 'Lists enrolled loyalty customers with points balance, visits, and total spend.',
      inputSchema: z.object({
        search: z.string().optional().describe('Filter by customer name or phone'),
        limit: z.number().int().min(1).max(100).optional().default(25),
      }),
      execute: async ({ search, limit }) => {
        const res = await getLoyaltyCustomersList(restaurantId, search || '', 1, limit);
        return {
          total: Number(res?.totalRecords ?? 0),
          customers: (res?.customers || []).map((c: Record<string, unknown>) => ({
            name: c.customer_name || c.name || 'Guest',
            phone: c.customer_phone || c.phone || '',
            points_balance: Number(c.points_balance ?? 0),
            total_visits: Number(c.total_visits ?? 0),
            total_spent: Number(c.total_spent ?? 0),
          })),
        };
      },
    }),

    listLoyaltyRewards: tool({
      description: 'Lists configured loyalty rewards with points required and discount values.',
      inputSchema: z.object({
        limit: z.number().int().min(1).max(50).optional().default(25),
      }),
      execute: async ({ limit }) => {
        const res = await getLoyaltyRewards(restaurantId, 1, limit);
        return {
          total: Number(res?.totalRecords ?? 0),
          rewards: (res?.rewards || []).map((r: Record<string, unknown>) => ({
            name: r.name,
            points_required: Number(r.points_required ?? 0),
            reward_type: r.reward_type,
            discount_value: Number(r.discount_value ?? 0),
            min_purchase_amount: Number(r.min_purchase_amount ?? 0),
            is_active: Boolean(r.is_active),
          })),
        };
      },
    }),

    listLoyaltyTransactions: tool({
      description: 'Lists loyalty points transactions (earn, redeem, manual adjustments).',
      inputSchema: z.object({
        type: z.enum(['EARN', 'REDEEM', 'ADJUST']).optional(),
        limit: z.number().int().min(1).max(100).optional().default(25),
      }),
      execute: async ({ type, limit }) => {
        const res = await getLoyaltyTransactionsList(restaurantId, 1, limit, type);
        return {
          total: Number(res?.totalRecords ?? 0),
          transactions: res?.transactions || [],
        };
      },
    }),

    adjustLoyaltyPoints: tool({
      description:
        'Adds or deducts loyalty points for one or multiple customers by `customer_name` or `phone` (use `items` array for >1 customers). Requires user approval.',
      inputSchema: z.object({
        items: z
          .array(
            z.object({
              customer_name: z.string().optional(),
              phone: z.string().optional(),
              points_delta: z.number().int(),
              reason: z.string().optional(),
            })
          )
          .optional(),
        customer_name: z.string().optional(),
        phone: z.string().optional(),
        points_delta: z.number().int().optional(),
        reason: z.string().optional(),
      }),
      execute: async (args) => {
        const entries =
          args.items && args.items.length > 0
            ? args.items
            : args.points_delta !== undefined && (args.customer_name || args.phone)
            ? [
                {
                  customer_name: args.customer_name,
                  phone: args.phone,
                  points_delta: args.points_delta,
                  reason: args.reason,
                },
              ]
            : [];
        if (entries.length === 0) {
          return { error: 'Provide `items` array or `customer_name`/`phone` and `points_delta`.' };
        }
        return runBulkMutation(entries, 'adjustLoyaltyPoints', async (entry) => {
          const query = (entry.phone || entry.customer_name || '').trim();
          const res = await getLoyaltyCustomersList(restaurantId, query, 1, 10);
          const match = (res?.customers || []).find((c: Record<string, unknown>) => {
            const cName = String(c.customer_name || c.name || '').toLowerCase();
            const cPhone = String(c.customer_phone || c.phone || '').toLowerCase();
            return (
              (entry.phone && cPhone.includes(entry.phone.trim().toLowerCase())) ||
              (entry.customer_name && cName === entry.customer_name.trim().toLowerCase()) ||
              (entry.customer_name && cName.includes(entry.customer_name.trim().toLowerCase()))
            );
          }) as Record<string, unknown> | undefined;
          if (!match || !match.id) {
            throw new Error(`Could not find loyalty customer "${query}".`);
          }
          return adjustCustomerPoints(
            restaurantId,
            String(match.id),
            entry.points_delta,
            entry.reason || 'AI points adjustment'
          );
        });
      },
    }),

    createLoyaltyReward: tool({
      description:
        'Creates one or multiple loyalty rewards (use `items` array for >1 rewards). Requires user approval.',
      inputSchema: z.object({
        items: z
          .array(
            z.object({
              name: z.string().min(1),
              points_required: z.number().int().positive(),
              reward_type: z.enum(['FIXED_DISCOUNT', 'PERCENTAGE_DISCOUNT', 'FREE_ITEM']),
              discount_value: z.number().nonnegative().optional().default(0),
              min_purchase_amount: z.number().nonnegative().optional().default(0),
              valid_until: z.string().optional(),
              product_names: z.array(z.string()).optional(),
            })
          )
          .optional(),
        name: z.string().optional(),
        points_required: z.number().int().positive().optional(),
        reward_type: z.enum(['FIXED_DISCOUNT', 'PERCENTAGE_DISCOUNT', 'FREE_ITEM']).optional(),
        discount_value: z.number().nonnegative().optional().default(0),
        min_purchase_amount: z.number().nonnegative().optional().default(0),
        valid_until: z.string().optional(),
        product_names: z.array(z.string()).optional(),
      }),
      execute: async (args) => {
        const entries =
          args.items && args.items.length > 0
            ? args.items
            : args.name && args.points_required && args.reward_type
            ? [
                {
                  name: args.name,
                  points_required: args.points_required,
                  reward_type: args.reward_type,
                  discount_value: args.discount_value,
                  min_purchase_amount: args.min_purchase_amount,
                  valid_until: args.valid_until,
                  product_names: args.product_names,
                },
              ]
            : [];
        if (entries.length === 0) {
          return { error: 'Provide `items` array or `name`, `points_required`, and `reward_type`.' };
        }
        const allProducts = entries.some((e) => e.reward_type === 'FREE_ITEM')
          ? await ProductsService.listProducts(restaurantId, {})
          : [];
        return runBulkMutation(entries, 'createLoyaltyReward', async (entry) => {
          const selectedProductIds: string[] = [];
          if (entry.reward_type === 'FREE_ITEM' && entry.product_names?.length) {
            for (const pName of entry.product_names) {
              const found = allProducts.find(
                (p) => p.name.trim().toLowerCase() === pName.trim().toLowerCase()
              );
              if (found) selectedProductIds.push(found.id);
            }
            if (selectedProductIds.length === 0) {
              throw new Error(`Could not find matching menu product(s) for FREE_ITEM reward "${entry.name}".`);
            }
          }
          return createLoyaltyReward(restaurantId, {
            name: entry.name,
            points_required: entry.points_required,
            reward_type: entry.reward_type,
            discount_value: entry.reward_type === 'FREE_ITEM' ? 0 : entry.discount_value ?? 0,
            selected_product_ids: selectedProductIds,
            min_purchase_amount: entry.min_purchase_amount ?? 0,
            valid_until: entry.valid_until || null,
          });
        });
      },
    }),

    deleteLoyaltyReward: tool({
      description:
        'Deletes one or multiple loyalty rewards by `name` (use `items` array for >1 rewards). Requires user approval.',
      inputSchema: z.object({
        items: z.array(z.object({ name: z.string().min(1) })).optional(),
        name: z.string().optional(),
      }),
      execute: async (args) => {
        const entries =
          args.items && args.items.length > 0
            ? args.items
            : args.name
            ? [{ name: args.name }]
            : [];
        if (entries.length === 0) {
          return { error: 'Provide `items` array or reward `name`.' };
        }
        const rewardsRes = await getLoyaltyRewards(restaurantId, 1, 100);
        const rewards = (rewardsRes?.rewards || []) as Array<{ id: string; name: string }>;
        return runBulkMutation(entries, 'deleteLoyaltyReward', async ({ name }) => {
          const match = rewards.find((r) => r.name.trim().toLowerCase() === name.trim().toLowerCase());
          if (!match) {
            throw new Error(`Could not find loyalty reward "${name}".`);
          }
          await deleteLoyaltyReward(restaurantId, match.id);
          return { deletedReward: match.name };
        });
      },
    }),

    updateLoyaltySettings: tool({
      description:
        'Updates loyalty program settings (enable/disable, earning rate, redemption rate, min order amount). Requires user approval.',
      inputSchema: z.object({
        is_enabled: z.boolean().optional(),
        points_earning_rate: z.number().nonnegative().optional(),
        points_redemption_rate_points: z.number().positive().optional(),
        points_redemption_rate_amount: z.number().positive().optional(),
        min_order_amount: z.number().nonnegative().optional(),
        loyalty_mode: z.enum(['POINTS', 'PUNCH_CARD', 'HYBRID']).optional(),
      }),
      execute: async (args) => {
        const updated = await updateLoyaltySettings(restaurantId, args);
        return { status: 'EXECUTED', settings: updated };
      },
    }),
  };

  const CATALOG_LOOKUP_TOOLS = new Set([
    'listIngredients',
    'listRecipes',
    'listCategories',
    'listSuppliers',
    'listProducts',
    'listLoyaltyCustomers',
    'listLoyaltyRewards',
  ]);

  const compactForModel = (toolName: string, raw: unknown): unknown => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
    const maxItems = CATALOG_LOOKUP_TOOLS.has(toolName) ? 80 : 8;
    const obj = raw as Record<string, unknown>;
    const compacted: Record<string, unknown> = {};
    let didTruncate = false;
    for (const [k, v] of Object.entries(obj)) {
      if (Array.isArray(v) && v.length > maxItems) {
        compacted[k] = v.slice(0, maxItems);
        compacted[`${k}_total_count`] = v.length;
        didTruncate = true;
      } else {
        compacted[k] = v;
      }
    }
    if (didTruncate) {
      compacted.ui_note = `Truncated arrays to ${maxItems} items for brevity; full data is rendered in the UI.`;
    }
    return compacted;
  };

  const tools: ToolSet = {};
  const toolApproval: Record<string, 'user-approval'> = {};

  for (const [name, definition] of Object.entries(allTools)) {
    if (AIAccessControlService.isToolAuthorized(name, profile)) {
      const isMutating = MUTATING_TOOL_NAMES.has(name);
      if (isMutating) {
        tools[name] = definition;
        toolApproval[name] = 'user-approval';
      } else {
        tools[name] = {
          ...definition,
          toModelOutput: ({ output }: { output: unknown }) => ({
            type: 'json' as const,
            value: compactForModel(name, output) as never,
          }),
        };
      }
    }
  }

  return { tools, toolApproval };
}

