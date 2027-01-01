import { generateText, isFileUIPart, isToolUIPart, Output, type UIMessage } from 'ai';
import { z } from 'zod';
import { getAIModel } from './model';
import { logger } from '@/lib/logger';

export const AI_DOMAINS = [
  'analytics',
  'menu',
  'orders',
  'finance',
  'inventory',
  'loyalty',
  'tables',
  'settings',
  'external',
] as const;

export type AIDomain = (typeof AI_DOMAINS)[number];

export const DOMAIN_TOOLS: Record<AIDomain, readonly string[]> = {
  analytics: [
    'getSalesSummary',
    'getSalesTrend',
    'getHourlySales',
    'getTopProducts',
    'getProductSales',
    'getBottomProducts',
    'getCategoryPerformance',
    'getAverageOrderValue',
    'getCancellationRate',
    'comparePeriods',
  ],
  menu: [
    'listProducts',
    'createProduct',
    'updateProduct',
    'deleteProduct',
    'listCategories',
    'createCategory',
    'deleteCategory',
    'reorderCategories',
    'reorderMenuItems',
  ],
  orders: ['listOrders', 'getOrderStatus', 'getOrderDetails', 'getOrderAndKitchenTimingAnalytics'],
  finance: [
    'getFinanceSummary',
    'listFinanceTransactions',
    'getTillReconciliation',
    'createExpense',
    'deleteExpense',
  ],
  inventory: [
    'getInventorySummary',
    'listLowStockIngredients',
    'updateIngredientStock',
    'listIngredients',
    'createIngredient',
    'deleteIngredient',
    'listRecipes',
    'createRecipe',
    'deleteRecipe',
    'listSuppliers',
    'createSupplier',
    'deleteSupplier',
    'recordWastage',
    'createPurchaseOrder',
    'deletePurchaseOrder',
  ],
  tables: [
    'getTableOccupancy',
    'getTableTurnover',
    'getAverageTableTurnTime',
    'getTableUtilization',
    'getTableUsageByHour',
    'getTablePerformance',
    'getTopTablesByRevenue',
    'getBottomTablesByRevenue',
    'getTableCapacityPerformance',
    'getRevenuePerTableHour',
    'getTableOperationsInsights',
  ],
  settings: ['getRestaurantSettings', 'updateRestaurantSettings'],
  loyalty: [
    'getLoyaltyOverview',
    'listLoyaltyCustomers',
    'listLoyaltyRewards',
    'listLoyaltyTransactions',
    'adjustLoyaltyPoints',
    'createLoyaltyReward',
    'deleteLoyaltyReward',
    'updateLoyaltySettings',
  ],
  external: ['searchRestaurantKnowledge', 'getHolidays', 'getWeather'],
};

const TOOL_TO_DOMAIN = new Map<string, AIDomain>();
for (const domain of AI_DOMAINS) {
  for (const toolName of DOMAIN_TOOLS[domain]) {
    TOOL_TO_DOMAIN.set(toolName, domain);
  }
}

export interface RouterResult {
  domains: AIDomain[];
  hasImage: boolean;
  via: 'approval-resume' | 'image-default' | 'flash-lite' | 'fallback';
  usage: {
    inputTokens: number;
    cachedInputTokens: number;
    outputTokens: number;
    totalTokens: number;
  };
}

const ZERO_USAGE = {
  inputTokens: 0,
  cachedInputTokens: 0,
  outputTokens: 0,
  totalTokens: 0,
};

function extractTextFromUIMessage(msg: UIMessage | undefined): string {
  if (!msg || !Array.isArray(msg.parts)) return '';
  return msg.parts
    .filter((p): p is { type: 'text'; text: string } => p.type === 'text' && typeof p.text === 'string')
    .map((p) => p.text.trim())
    .filter(Boolean)
    .join(' ');
}

function getToolNameFromPart(part: unknown): string | null {
  if (!part || typeof part !== 'object') return null;
  const p = part as { type?: string; toolName?: string };
  if (typeof p.toolName === 'string' && p.toolName) return p.toolName;
  if (typeof p.type === 'string' && p.type.startsWith('tool-') && p.type !== 'tool-invocation') {
    return p.type.slice(5);
  }
  return null;
}

/**
 * Resolves 1-2 relevant tool domains for the current request using fast-paths
 * for approval resumes / images and a tiny `gemini-2.5-flash-lite` classifier.
 */
export async function routeQueryDomains(messages: UIMessage[]): Promise<RouterResult> {
  const lastMsg = messages[messages.length - 1];

  // Fast-path 1: Approval resume (last assistant message has approval-responded tool parts)
  if (lastMsg?.role === 'assistant' && Array.isArray(lastMsg.parts)) {
    const matchedDomains = new Set<AIDomain>();
    let hasApprovalResume = false;
    for (const part of lastMsg.parts) {
      if (isToolUIPart(part) && part.state === 'approval-responded') {
        hasApprovalResume = true;
        const toolName = getToolNameFromPart(part);
        const domain = toolName ? TOOL_TO_DOMAIN.get(toolName) : undefined;
        if (domain) matchedDomains.add(domain);
      }
    }
    if (hasApprovalResume && matchedDomains.size > 0) {
      return {
        domains: Array.from(matchedDomains),
        hasImage: false,
        via: 'approval-resume',
        usage: ZERO_USAGE,
      };
    }
  }

  // Find latest user message and up to 2 prior short text snippets for follow-up context
  const userMessages = messages.filter((m) => m.role === 'user');
  const latestUser = userMessages[userMessages.length - 1];
  const hasImage = Boolean(
    latestUser &&
      Array.isArray(latestUser.parts) &&
      latestUser.parts.some((p) => isFileUIPart(p) && p.mediaType?.startsWith('image/'))
  );

  const latestText = extractTextFromUIMessage(latestUser);

  // Fast-path 2: Image uploaded without specific text -> load image-document domains directly
  if (hasImage && (!latestText || latestText.length < 15)) {
    return {
      domains: ['menu', 'inventory', 'finance'],
      hasImage: true,
      via: 'image-default',
      usage: ZERO_USAGE,
    };
  }

  const contextSnippets = messages
    .slice(-5, -1)
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .map((m) => {
      const txt = extractTextFromUIMessage(m);
      return txt ? `${m.role}: ${txt.slice(0, 120)}` : '';
    })
    .filter(Boolean)
    .slice(-2);

  try {
    const { model } = getAIModel(process.env.AI_ROUTER_MODEL || 'gemini-3.5-flash-lite');
    const routerPrompt = [
      contextSnippets.length > 0 ? `Recent context:\n${contextSnippets.join('\n')}` : '',
      hasImage ? 'Note: User attached an image (could be a menu, receipt, bill, stock sheet, or recipe).' : '',
      `User query: "${latestText || '(image attached)'}"`,
    ]
      .filter(Boolean)
      .join('\n');

    const { output, usage, providerMetadata } = await generateText({
      model,
      system: [
        'Classify the restaurant admin query into 1 or 2 relevant tool domains.',
        'Domains:',
        '- analytics: sales, revenue, trends, hourly rush, top/bottom dishes, categories, AOV, cancellations, period comparison',
        '- menu: menu items/products, prices, categories, reordering menu',
        '- orders: order list, order status, kitchen prep/wait timing',
        '- finance: P&L, profit/loss, ledger transactions, till reconciliation, expenses',
        '- inventory: ingredients, stock levels, low stock, recipes/BOM, suppliers, wastage, purchase orders',
        '- loyalty: loyalty program settings, member points, rewards catalog, points adjustments/transactions',
        '- tables: table occupancy, turnover, turn time, utilization, floor/table performance',
        '- settings: restaurant branding, profile, contact, operating hours, tax/bill display',
        '- external: restaurant policies/FAQ/SOP knowledge, holidays, weather',
      ].join('\n'),
      prompt: routerPrompt,
      output: Output.object({
        schema: z.object({
          domains: z.array(z.enum(AI_DOMAINS)).min(1).max(2),
        }),
      }),
    });

    const inputTokens = usage?.inputTokens ?? 0;
    const meta = providerMetadata?.google as
      | { usageMetadata?: { cachedContentTokenCount?: number } }
      | undefined;
    const cachedInputTokens =
      usage?.inputTokenDetails?.cacheReadTokens ??
      Number(meta?.usageMetadata?.cachedContentTokenCount ?? 0);
    const outputTokens = usage?.outputTokens ?? 0;
    const totalTokens = usage?.totalTokens ?? inputTokens + outputTokens;

    const domains = output?.domains?.length ? output.domains : (['analytics'] as AIDomain[]);

    logger.info('ai domain route', {
      via: 'flash-lite',
      domains,
      hasImage,
      inputTokens,
      cachedInputTokens,
      outputTokens,
    });

    return {
      domains,
      hasImage,
      via: 'flash-lite',
      usage: { inputTokens, cachedInputTokens, outputTokens, totalTokens },
    };
  } catch (err) {
    logger.error('ai domain route fallback', {
      error: err instanceof Error ? err.message : String(err),
    });
    return {
      domains: hasImage ? ['menu', 'inventory', 'finance'] : ['analytics', 'orders'],
      hasImage,
      via: 'fallback',
      usage: ZERO_USAGE,
    };
  }
}

export function getActiveToolNamesForDomains(
  domains: AIDomain[],
  authorizedToolNames: string[]
): string[] {
  const allowed = new Set<string>();
  for (const domain of domains) {
    for (const toolName of DOMAIN_TOOLS[domain] ?? []) {
      allowed.add(toolName);
    }
  }
  const filtered = authorizedToolNames.filter((name) => allowed.has(name));
  return filtered.length > 0 ? filtered : authorizedToolNames;
}

