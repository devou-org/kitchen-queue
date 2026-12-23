import { jsonSchema, tool, type ToolSet } from 'ai';
import type { AIModuleName } from '../modules/ai-module.interface';
import type { AIModuleRegistry } from '../registry/ai-module.registry';
import { AIAccessControlService, type RestaurantAccessProfile } from '../security/ai-access-control.service';
import { classifyAIError } from '../errors/ai-error-handler';
import { AIApprovalService } from './ai-approval.service';
import {
  MUTATING_TOOLS,
  executeApprovedWriteTool,
  resolveAndPreviewWriteTool,
} from './ai-write-executor';

const HEAVY_ANALYTICS_TOOLS = new Set([
  'getSalesSummary',
  'getSalesTrend',
  'getHourlySales',
  'getTopProducts',
  'getBottomProducts',
  'getCategoryPerformance',
  'comparePeriods',
  'getFinanceSummary',
  'listFinanceTransactions',
  'getTablePerformance',
  'getTopTablesByRevenue',
  'getBottomTablesByRevenue',
  'getRevenuePerTableHour',
  'getTableOperationsInsights',
  'getOrderAndKitchenTimingAnalytics',
]);

/**
 * Crisp, non-overlapping 1-line descriptions to minimize tool definition tokens
 * and prevent the model from calling redundant tools.
 */
const COMPACT_TOOL_DESCRIPTIONS: Record<string, string> = {
  getSalesSummary: 'Total revenue, paid orders, AOV, GST, cancellation %, payment breakdown.',
  getSalesTrend: 'Daily/weekly/monthly sales trend (not hourly).',
  getHourlySales: 'Hourly sales & order counts (0-23) for peak rush hours.',
  getTopProducts: 'Top-selling menu items by qty and revenue.',
  getBottomProducts: 'Lowest-selling or zero-sales menu items.',
  getCategoryPerformance: 'Sales & revenue breakdown by menu category.',
  getAverageOrderValue: 'Average order value (AOV) over a date range.',
  getCancellationRate: 'Cancelled orders count, %, and revenue lost.',
  comparePeriods: 'Compare revenue, orders, and AOV between two date ranges.',
  listProducts: 'List/search menu catalog items and prices (not sales rankings).',
  createProduct: 'Create a new menu product (requires approval).',
  updateProduct: 'Update an existing menu product (requires approval).',
  deleteProduct: 'Delete a menu product (requires approval).',
  listCategories: 'List menu categories.',
  createCategory: 'Create a new menu category (requires approval).',
  deleteCategory: 'Delete a menu category (requires approval).',
  listOrders: 'List recent orders by status or type.',
  getOrderStatus: 'Get status of a specific order.',
  getOrderAndKitchenTimingAnalytics: 'Order lifecycle durations, wait time, kitchen prep & bottlenecks (HH:MM).',
  getInventorySummary: 'Menu product stock counts only (available/low/out); not raw ingredients.',
  listLowStockIngredients: 'Raw ingredients currently low or out of stock.',
  updateIngredientStock: 'Update a raw ingredient stock quantity (requires approval).',
  getFinanceSummary: 'Total revenue, expenses, net profit, and margin.',
  listFinanceTransactions: 'List recent finance ledger entries.',
  getTillReconciliation: 'Cash till opening, expected, and counted reconciliation.',
  createExpense: 'Record a new expense entry (requires approval).',
  deleteExpense: 'Delete an expense entry by ID (requires approval).',
  getTableOccupancy: 'Current occupied vs available tables and occupancy %.',
  getTableTurnover: 'Table turnover rate, completed sessions, avg turn time.',
  getAverageTableTurnTime: 'Average, fastest, and slowest table turn times.',
  getTableUtilization: 'Available vs occupied table hours and utilization %.',
  getTableUsageByHour: 'Hourly table sessions and occupancy %.',
  getTablePerformance: 'Per-table sessions, revenue, party size, and turn time.',
  getTopTablesByRevenue: 'Top revenue-generating tables.',
  getBottomTablesByRevenue: 'Lowest revenue-generating tables.',
  getTableCapacityPerformance: 'Seat utilization comparing party size vs capacity.',
  getRevenuePerTableHour: 'Total table revenue per occupied table hour.',
  getTableOperationsInsights: 'Table occupancy duration, wait/prep/serving times, turnover & anomalies.',
  searchRestaurantKnowledge: 'Restaurant operating hours, active staff count, and settings.',
  getHolidays: 'Public/national/state holidays in a date range.',
  getWeather: 'Weather forecast (temp, rain, conditions) for a date range.',
};

/**
 * Compacts large tool outputs sent back into the model context while keeping
 * full output intact in UIMessage parts for tables and charts.
 */
export function compactToolOutputForModel(toolName: string, output: any): any {
  if (!output || typeof output !== 'object') return output;

  const trimRows = (rows: any[], limit = 10) =>
    Array.isArray(rows)
      ? { count: rows.length, rows: rows.slice(0, limit), truncated: rows.length > limit }
      : rows;

  switch (toolName) {
    case 'listProducts':
      return { total: output.total, ...trimRows(output.products, 12) };
    case 'listOrders':
      return { total: output.total, ...trimRows(output.orders, 10) };
    case 'listLowStockIngredients':
      return { total: output.total, ...trimRows(output.ingredients, 12) };
    case 'listFinanceTransactions':
      return { total: output.total, ...trimRows(output.transactions, 10) };
    case 'getTopProducts':
      return { date_from: output.date_from, date_to: output.date_to, ...trimRows(output.top_products, 10) };
    case 'getBottomProducts':
      return { date_from: output.date_from, date_to: output.date_to, ...trimRows(output.bottom_products, 10) };
    case 'getCategoryPerformance':
      return { date_from: output.date_from, date_to: output.date_to, ...trimRows(output.categories, 12) };
    case 'getSalesTrend':
      return { period: output.period, ...trimRows(output.trend, 14) };
    case 'getHourlySales':
      return { date_from: output.date_from, date_to: output.date_to, ...trimRows(output.hourly, 24) };
    case 'getTablePerformance':
      return Array.isArray(output) ? trimRows(output, 12) : output;
    default:
      return output;
  }
}

export function getToolTimeoutMs(name: string): number {
  return HEAVY_ANALYTICS_TOOLS.has(name) ? 12000 : 5500;
}

/**
 * Returns the current business calendar date (YYYY-MM-DD) in Asia/Kolkata.
 */
export function getISTBusinessDate(date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(date);
}

/**
 * Returns Google providerOptions configured for the lowest thinking level/budget
 * supported by the configured Gemini model.
 */
export function getLowestThinkingProviderOptions(modelId: string): {
  google: { thinkingConfig: { thinkingLevel?: 'minimal' | 'low'; thinkingBudget?: number } };
} {
  const m = modelId.replace(/^models\//, '').toLowerCase();

  // Models using thinkingLevel with 'minimal' supported
  if (
    m.includes('gemini-3-flash') ||
    m.includes('gemini-flash-lite') ||
    m.includes('gemini-3.5-flash-lite') ||
    m.includes('nano-banana')
  ) {
    return { google: { thinkingConfig: { thinkingLevel: 'minimal' } } };
  }

  // Models using thinkingLevel where 'low' is the minimum supported level
  if (
    m === 'gemini-flash-latest' ||
    m === 'gemini-pro-latest' ||
    m.includes('gemini-3-pro') ||
    m.includes('gemini-3.1-pro') ||
    m.includes('gemini-4-')
  ) {
    return { google: { thinkingConfig: { thinkingLevel: 'low' } } };
  }

  // Gemini 2.5 Pro minimum thinking budget is 128
  if (m.includes('gemini-2.5-pro')) {
    return { google: { thinkingConfig: { thinkingBudget: 128 } } };
  }

  // Gemini 2.5 Flash / Flash-Lite / fallback support budget 0
  return { google: { thinkingConfig: { thinkingBudget: 0 } } };
}

/**
 * Recursively converts Gemini uppercase FunctionDeclaration schemas (OBJECT, STRING, etc.)
 * into standard JSON Schema 7 for AI SDK v7 tools.
 */
export function convertGeminiSchemaToJsonSchema(schema: any): Record<string, any> {
  if (!schema || typeof schema !== 'object') {
    return { type: 'object', properties: {} };
  }

  const out: Record<string, any> = {};
  if (typeof schema.type === 'string') {
    out.type = schema.type.toLowerCase();
  }
  if (schema.description) out.description = schema.description;
  if (Array.isArray(schema.enum)) out.enum = schema.enum;
  if (Array.isArray(schema.required)) out.required = schema.required;

  if (schema.properties && typeof schema.properties === 'object') {
    const props: Record<string, any> = {};
    for (const [key, val] of Object.entries(schema.properties)) {
      props[key] = convertGeminiSchemaToJsonSchema(val);
    }
    out.properties = props;
  } else if (out.type === 'object') {
    out.properties = {};
  }

  if (schema.items) {
    out.items = convertGeminiSchemaToJsonSchema(schema.items);
  }

  return out;
}

async function runWithTimeoutAndAbort<T>(
  fn: () => Promise<T>,
  timeoutMs: number,
  toolName: string,
  abortSignal?: AbortSignal
): Promise<T> {
  if (abortSignal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  let timerId: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;

  try {
    const timeoutPromise = new Promise<never>((_, reject) => {
      timerId = setTimeout(() => reject(new Error(`TOOL_TIMEOUT:${toolName}:${timeoutMs}`)), timeoutMs);
    });

    const abortPromise = new Promise<never>((_, reject) => {
      if (!abortSignal) return;
      onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
      abortSignal.addEventListener('abort', onAbort, { once: true });
    });

    return await Promise.race([fn(), timeoutPromise, abortPromise]);
  } finally {
    if (timerId) clearTimeout(timerId);
    if (abortSignal && onAbort) abortSignal.removeEventListener('abort', onAbort);
  }
}

export function buildAuthorizedAISDKTools(params: {
  registry: AIModuleRegistry;
  allowedModules: AIModuleName[];
  accessProfile: RestaurantAccessProfile;
  restaurantId: string;
  userId: string;
  sessionId: string;
}): { tools: ToolSet; toolApproval: Record<string, any> } {
  const { registry, allowedModules, accessProfile, restaurantId, userId, sessionId } = params;
  const authorizedEntries =
    allowedModules.length > 0 ? registry.getAuthorizedToolEntries(allowedModules, accessProfile) : [];

  const tools: ToolSet = {};
  const toolApproval: Record<string, any> = {};

  for (const entry of authorizedEntries) {
    const toolName = entry.name;
    const rawParams = entry.declaration?.parameters || { type: 'OBJECT', properties: {} };
    const standardSchema = convertGeminiSchemaToJsonSchema(rawParams);

    if (MUTATING_TOOLS.has(toolName)) {
      toolApproval[toolName] = async (input: Record<string, any>, options: { toolCallId: string }) => {
        try {
          const resolved = await resolveAndPreviewWriteTool(toolName, input || {}, restaurantId, userId);
          await AIApprovalService.recordPendingApproval({
            toolCallId: options.toolCallId,
            restaurantId,
            userId,
            sessionId,
            toolName,
            actionType: resolved.actionType,
            args: resolved.resolvedArgs,
            preview: resolved.preview,
          });
          return {
            type: 'user-approval' as const,
            reason: resolved.preview.title,
          };
        } catch (err: any) {
          const classified = classifyAIError(err);
          return {
            type: 'denied' as const,
            reason: classified.userMessage,
          };
        }
      };
    }

    tools[toolName] = tool({
      description: COMPACT_TOOL_DESCRIPTIONS[toolName] || entry.declaration?.description || toolName,
      inputSchema: jsonSchema<Record<string, any>>(standardSchema),
      toModelOutput: ({ output }) => ({
        type: 'json',
        value: compactToolOutputForModel(toolName, output) ?? null,
      }),
      execute: async (input, { abortSignal, toolCallId }) => {
        // Always re-verify authorization inside every execute
        AIAccessControlService.assertToolAuthorized(toolName, accessProfile);

        if (MUTATING_TOOLS.has(toolName)) {
          const claimed = await AIApprovalService.claimApprovalDecision({
            toolCallId,
            toolName,
            restaurantId,
            userId,
            decision: 'approved',
            accessProfile,
          });

          try {
            const result = await runWithTimeoutAndAbort(
              () => executeApprovedWriteTool(claimed, restaurantId),
              getToolTimeoutMs(toolName),
              toolName,
              abortSignal
            );
            await AIApprovalService.markResult(claimed.id, 'EXECUTED', result);
            return result;
          } catch (execErr: any) {
            await AIApprovalService.markResult(claimed.id, 'FAILED', { error: execErr?.message || 'Execution failed' });
            throw execErr;
          }
        }

        try {
          const rawResult = await runWithTimeoutAndAbort(
            () =>
              registry.executeTool(toolName, input || {}, {
                restaurantId,
                userId,
                sessionId,
                accessProfile,
              }),
            getToolTimeoutMs(toolName),
            toolName,
            abortSignal
          );

          return typeof rawResult === 'object' && rawResult !== null && !Array.isArray(rawResult)
            ? rawResult
            : { result: rawResult };
        } catch (toolErr: any) {
          if (toolErr?.name === 'AbortError' || abortSignal?.aborted) {
            throw toolErr;
          }
          const isTimeout = String(toolErr?.message || '').startsWith('TOOL_TIMEOUT:');
          const classified = classifyAIError(toolErr);
          return {
            success: false,
            code: isTimeout ? 'TIMEOUT' : classified.code,
            error: isTimeout
              ? 'Tool timed out; data unavailable. Do not retry the same call.'
              : classified.userMessage,
          };
        }
      },
    });
  }

  return { tools, toolApproval };
}

