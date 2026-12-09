import { pool } from '@/lib/db';
import { AIRepository } from './ai.repository';
import { AIService, GeminiContent } from './ai.service';
import { AIModuleRegistry, createDefaultAIModuleRegistry } from './registry/ai-module.registry';
import { AIModuleRouter } from './router/ai-module.router';
import { AIAccessControlService } from './security/ai-access-control.service';
import { classifyAIError } from './errors/ai-error-handler';
import { buildUIBlocksFromToolCalls, AIUIBlock } from './ui/ai-ui-builder';
import { createAnalystGraph } from './graph/analyst-graph';

export type AIStreamEvent =
  | { type: 'ack'; message: string; sessionId?: string }
  | { type: 'step'; id: string; label: string; status: 'running' | 'completed' | 'error'; detail?: string }
  | { type: 'token'; text: string }
  | { type: 'ui_blocks'; blocks: AIUIBlock[] }
  | { type: 'confirmation'; data: any }
  | { type: 'error'; code: string; message: string }
  | { type: 'done'; payload: any };

export const ANALYST_REQUEST_TYPE = 'BUSINESS_ANALYST_CHAT';

/**
 * Gemini Function Declarations for Qdine AI Business Analyst
 */
const ANALYST_TOOLS_DECLARATIONS = [
  {
    functionDeclarations: [
      {
        name: 'getSalesSummary',
        description: 'Returns gross & paid revenue, order counts, subtotal, GST (collected for REGULAR or payable for COMPOSITION depending on restaurant setup), AOV, cancellation rate, and payment method breakdown (CASH, UPI, CARD, etc.).',
        parameters: {
          type: 'OBJECT',
          properties: {
            date_from: { type: 'STRING', description: 'YYYY-MM-DD start date' },
            date_to: { type: 'STRING', description: 'YYYY-MM-DD end date' }
          }
        }
      },
      {
        name: 'getSalesTrend',
        description: 'Returns daily/weekly/monthly sales trend, order counts, and revenue breakdown.',
        parameters: {
          type: 'OBJECT',
          properties: {
            period: { type: 'STRING', enum: ['daily', 'weekly', 'monthly'], description: 'Trend granularity' },
            date_from: { type: 'STRING', description: 'YYYY-MM-DD start' },
            date_to: { type: 'STRING', description: 'YYYY-MM-DD end' }
          }
        }
      },
      {
        name: 'getHourlySales',
        description: 'Returns hourly sales and order counts (0-23) for peak rush analysis.',
        parameters: {
          type: 'OBJECT',
          properties: {
            date_from: { type: 'STRING', description: 'YYYY-MM-DD start' },
            date_to: { type: 'STRING', description: 'YYYY-MM-DD end' }
          }
        }
      },
      {
        name: 'getTopProducts',
        description: 'Returns highest performing products by quantity sold and revenue.',
        parameters: {
          type: 'OBJECT',
          properties: {
            date_from: { type: 'STRING', description: 'YYYY-MM-DD start' },
            date_to: { type: 'STRING', description: 'YYYY-MM-DD end' },
            limit: { type: 'INTEGER', description: 'Max items to return (default 10)' }
          }
        }
      },
      {
        name: 'getBottomProducts',
        description: 'Returns lowest performing menu items or zero sales items.',
        parameters: {
          type: 'OBJECT',
          properties: {
            date_from: { type: 'STRING', description: 'YYYY-MM-DD start' },
            date_to: { type: 'STRING', description: 'YYYY-MM-DD end' },
            limit: { type: 'INTEGER', description: 'Max items to return (default 10)' }
          }
        }
      },
      {
        name: 'getCategoryPerformance',
        description: 'Returns sales breakdown by menu section/category.',
        parameters: {
          type: 'OBJECT',
          properties: {
            date_from: { type: 'STRING', description: 'YYYY-MM-DD start' },
            date_to: { type: 'STRING', description: 'YYYY-MM-DD end' }
          }
        }
      },
      {
        name: 'getAverageOrderValue',
        description: 'Returns Average Order Value (AOV) and revenue over a date range.',
        parameters: {
          type: 'OBJECT',
          properties: {
            date_from: { type: 'STRING', description: 'YYYY-MM-DD start' },
            date_to: { type: 'STRING', description: 'YYYY-MM-DD end' }
          }
        }
      },

      {
        name: 'getCancellationRate',
        description: 'Returns cancellation stats, cancelled order count, % and revenue lost. Defaults to today date if date_from and date_to are omitted.',
        parameters: {
          type: 'OBJECT',
          properties: {
            date_from: { type: 'STRING', description: 'YYYY-MM-DD start date (optional, defaults to today)' },
            date_to: { type: 'STRING', description: 'YYYY-MM-DD end date (optional, defaults to today)' }
          }
        }
      },
      {
        name: 'comparePeriods',
        description: 'Compares revenue, order volume, AOV between two date ranges with variance %.',
        parameters: {
          type: 'OBJECT',
          properties: {
            period1_from: { type: 'STRING', description: 'Period 1 YYYY-MM-DD start' },
            period1_to: { type: 'STRING', description: 'Period 1 YYYY-MM-DD end' },
            period2_from: { type: 'STRING', description: 'Period 2 YYYY-MM-DD start' },
            period2_to: { type: 'STRING', description: 'Period 2 YYYY-MM-DD end' }
          },
          required: ['period1_from', 'period1_to', 'period2_from', 'period2_to']
        }
      },
      {
        name: 'getInventorySummary',
        description: 'Returns current inventory status, low stock count, and out-of-stock items.',
        parameters: {
          type: 'OBJECT',
          properties: {}
        }
      },
      {
        name: 'searchRestaurantKnowledge',
        description: 'Returns general restaurant configuration, operating hours, active staff count, and menu categories.',
        parameters: {
          type: 'OBJECT',
          properties: {
            query: { type: 'STRING', description: 'Knowledge field to query' }
          }
        }
      },
      {
        name: 'getHolidays',
        description: 'Returns public, national, and state holidays within date range.',
        parameters: {
          type: 'OBJECT',
          properties: {
            startDate: { type: 'STRING', description: 'YYYY-MM-DD start' },
            endDate: { type: 'STRING', description: 'YYYY-MM-DD end' }
          },
          required: ['startDate', 'endDate']
        }
      },
      {
        name: 'getWeather',
        description: 'Returns weather metrics (temperature, rainfall, conditions) using Open-Meteo.',
        parameters: {
          type: 'OBJECT',
          properties: {
            startDate: { type: 'STRING', description: 'YYYY-MM-DD start' },
            endDate: { type: 'STRING', description: 'YYYY-MM-DD end' },
            includeHourly: { type: 'BOOLEAN', description: 'True for hourly weather breakdown.' }
          },
          required: ['startDate', 'endDate']
        }
      },
      {
        name: 'getTableOccupancy',
        description: 'Returns table occupancy rate, total tables, occupied tables, and available tables for a date range.',
        parameters: {
          type: 'OBJECT',
          properties: {
            date_from: { type: 'STRING', description: 'YYYY-MM-DD start' },
            date_to: { type: 'STRING', description: 'YYYY-MM-DD end' }
          }
        }
      },
      {
        name: 'getTableTurnover',
        description: 'Returns table turnover rate, total completed table sessions, and average turn time in minutes.',
        parameters: {
          type: 'OBJECT',
          properties: {
            date_from: { type: 'STRING', description: 'YYYY-MM-DD start' },
            date_to: { type: 'STRING', description: 'YYYY-MM-DD end' }
          }
        }
      },
      {
        name: 'getAverageTableTurnTime',
        description: 'Returns average, fastest, and slowest table turn times in minutes for closed table sessions.',
        parameters: {
          type: 'OBJECT',
          properties: {
            date_from: { type: 'STRING', description: 'YYYY-MM-DD start' },
            date_to: { type: 'STRING', description: 'YYYY-MM-DD end' }
          }
        }
      },
      {
        name: 'getTableUtilization',
        description: 'Returns total available table hours, occupied table hours, and utilization percentage.',
        parameters: {
          type: 'OBJECT',
          properties: {
            date_from: { type: 'STRING', description: 'YYYY-MM-DD start' },
            date_to: { type: 'STRING', description: 'YYYY-MM-DD end' }
          }
        }
      },
      {
        name: 'getTableUsageByHour',
        description: 'Returns hourly breakdown (0-23) of table sessions and occupancy percentage.',
        parameters: {
          type: 'OBJECT',
          properties: {
            date_from: { type: 'STRING', description: 'YYYY-MM-DD start' },
            date_to: { type: 'STRING', description: 'YYYY-MM-DD end' }
          }
        }
      },
      {
        name: 'getTablePerformance',
        description: 'Returns table-by-table performance stats including sessions, revenue, party size, and turn time.',
        parameters: {
          type: 'OBJECT',
          properties: {
            date_from: { type: 'STRING', description: 'YYYY-MM-DD start' },
            date_to: { type: 'STRING', description: 'YYYY-MM-DD end' }
          }
        }
      },
      {
        name: 'getTopTablesByRevenue',
        description: 'Returns top tables ranked by revenue generated.',
        parameters: {
          type: 'OBJECT',
          properties: {
            date_from: { type: 'STRING', description: 'YYYY-MM-DD start' },
            date_to: { type: 'STRING', description: 'YYYY-MM-DD end' },
            limit: { type: 'NUMBER', description: 'Number of top tables to return' }
          }
        }
      },
      {
        name: 'getBottomTablesByRevenue',
        description: 'Returns lowest revenue-generating tables for optimization analysis.',
        parameters: {
          type: 'OBJECT',
          properties: {
            date_from: { type: 'STRING', description: 'YYYY-MM-DD start' },
            date_to: { type: 'STRING', description: 'YYYY-MM-DD end' },
            limit: { type: 'NUMBER', description: 'Number of bottom tables to return' }
          }
        }
      },
      {
        name: 'getTableCapacityPerformance',
        description: 'Returns seat utilization efficiency by comparing average party size to table capacity.',
        parameters: {
          type: 'OBJECT',
          properties: {
            date_from: { type: 'STRING', description: 'YYYY-MM-DD start' },
            date_to: { type: 'STRING', description: 'YYYY-MM-DD end' }
          }
        }
      },
      {
        name: 'getRevenuePerTableHour',
        description: 'Returns total table revenue, total occupied table hours, and revenue per table hour.',
        parameters: {
          type: 'OBJECT',
          properties: {
            date_from: { type: 'STRING', description: 'YYYY-MM-DD start' },
            date_to: { type: 'STRING', description: 'YYYY-MM-DD end' }
          }
        }
      }
    ]
  }
];

const ANALYST_SYSTEM_INSTRUCTION = `You are Qdine AI Assistant, an agentic restaurant operations and business analyst assistant.

Your responsibility is to analyze restaurant performance and execute authorized operations (such as listing, creating, updating, or deleting menu products, checking orders, and updating ingredient stock) using the provided tool functions.

Core Rules:
1. Never invent business data:
   Never make up Revenue, Order count, Table turnover/occupancy, Product sales, Inventory quantities, Cancellation rates, Weather data, Holidays, Percentages, Trends, or Business dates.
   If required information is unavailable, clearly state that the data is unavailable.

2. Never directly access the database or write SQL:
   Strictly use provided tool functions to query or modify restaurant data.
   NEVER call mutating tools (createProduct, updateProduct, deleteProduct, createCategory, deleteCategory, updateIngredientStock, createExpense, deleteExpense) for read-only, analytical, or general questions. Only call them when the user explicitly asks to create, add, update, change, rename, or delete a specific item.
   When the user explicitly asks to create, add, update, or delete one or more items (e.g., "add two expenses..."), IMMEDIATELY call all required mutating tool(s) concurrently in 1 turn. Calling a mutating tool does NOT modify the database immediately — it generates the interactive confirmation card(s) for the user to approve. NEVER ask for confirmation in plain text before calling the tool.

3. Table, Order Timing & Kitchen Efficiency Analytics Rules:
   - Use getTableOperationsInsights for table occupancy duration, table wait/prep/serving times, turnover, utilization, and per-table comparisons/anomalies.
   - Use getOrderAndKitchenTimingAnalytics for order lifecycle durations, customer waiting time, kitchen preparation efficiency by item/category, bottleneck hours, on-time vs delayed %, and period comparisons.
   - ALWAYS display all durations and elapsed times in HH:MM format (e.g., 00:25, 01:10).
   - Explain what the metrics mean (anomalies, bottlenecks, % changes vs prior period) and give 1-2 concise, data-backed operational recommendations when relevant.
   - If has_sufficient_data is false, clearly state that there is not enough historical order/session data to generate reliable insights instead of fabricating trends. Clearly distinguish verified historical metrics from estimates.
   - Respect restaurant_id and date range filters (date_from, date_to).

4. Tool Selection & Efficiency Rules:
   - Execute all needed tools in 1 turn concurrently whenever multiple tools are required.
   - For comparisons between multiple date ranges (e.g. today vs yesterday), request all date-specific tool calls together in 1 single turn concurrently (e.g. call getHourlySales for date 1 AND getHourlySales for date 2 in the same turn).
   - For demand forecasting, dish prep planning, or targets for tomorrow/future dates, you MUST ALWAYS call 'getTopProducts' (or 'getSalesSummary'), 'getHolidays', and 'getWeather' CONCURRENTLY in 1 single turn.
   - All tool date parameters default automatically to today's business date. Never call searchRestaurantKnowledge just to look up today's date.
   - Never call searchRestaurantKnowledge unless specifically asked about staff, operating hours, or restaurant settings.
   - Never re-call the same tool function with identical arguments if you have already received its data in Turn 1.
   - NEVER call fallback or read-only tools (such as listProducts or searchRestaurantKnowledge) when a requested action or tool is unavailable or locked. If you cannot perform a requested action or lack the required tool, immediately and concisely state that you do not have access to perform it.

5. Demand Forecasting, Weather & Holiday Analysis Rules:
   - When estimating prep targets for tomorrow/future dates, calculate baseline sales from past days, then adjust using:
     • Holiday impact (e.g., public holidays/festivals increase order volume).
     • Weather impact (e.g., heavy rain increases hot item/biryani/tea delivery demand, mild rain affects dine-in).
   - Explicitly mention the holiday status and weather forecast for tomorrow in your response when giving prep advice.

6. Concise Answer Formatting (Token Efficient):
   - Direct, brief, and concise.
   - No unnecessary recommendations or filler text unless explicitly requested.
   - Format currency in INR (₹). Short 2-4 bullet points max.`;

function resolveSimpleReadOnlyToolCall(
  message: string,
  allowedToolNames: Set<string>
): Array<{ name: string; args: Record<string, any> }> {
  const q = (message || '').trim();
  if (!q || q.length > 140) return [];
  if (/\b(add|create|new|update|change|edit|modify|set|move|rename|delete|remove|deactivate|adjust|restock|increment|decrement|increase|decrease|reduce|raise|lower|replenish|deduct|bump|refill|make)\b/i.test(q)) {
    return [];
  }

  // Compute business calendar dates in Asia/Kolkata (or local) instead of UTC toISOString()
  const istNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
  const fmt = (d: Date) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };
  const today = fmt(istNow);
  const yesterdayDate = new Date(istNow);
  yesterdayDate.setDate(istNow.getDate() - 1);
  const yesterday = fmt(yesterdayDate);
  const weekStartDate = new Date(istNow);
  weekStartDate.setDate(istNow.getDate() - 6);
  const weekStart = fmt(weekStartDate);
  const monthStart = `${istNow.getFullYear()}-${String(istNow.getMonth() + 1).padStart(2, '0')}-01`;

  let date_from = weekStart;
  let date_to = today;
  if (/\byesterday\b/i.test(q) && !/\btoday\b/i.test(q)) {
    date_from = yesterday;
    date_to = yesterday;
  } else if (/\btoday\b/i.test(q) && !/\byesterday\b/i.test(q)) {
    date_from = today;
    date_to = today;
  } else if (/\bthis\s+(?:month|moth)\b/i.test(q)) {
    date_from = monthStart;
    date_to = today;
  } else if (/\blast\s+week\b/i.test(q)) {
    const lwEnd = new Date(istNow);
    lwEnd.setDate(istNow.getDate() - 7);
    const lwStart = new Date(istNow);
    lwStart.setDate(istNow.getDate() - 13);
    date_from = fmt(lwStart);
    date_to = fmt(lwEnd);
  }

  const limitMatch = q.match(/\b(?:top|bottom|first|last)\s+(\d{1,2})\b/i);
  const limit = limitMatch ? Math.min(20, Math.max(1, Number(limitMatch[1]))) : 5;

  if (/\b(top|best\s*selling|highest\s*selling|most\s*sold|popular)\b.*\b(items?|products?|dishes?|sellers?)\b/i.test(q) && allowedToolNames.has('getTopProducts')) {
    return [{ name: 'getTopProducts', args: { date_from, date_to, limit } }];
  }
  if (/\b(bottom|worst|least|slowest)\b.*\b(items?|products?|dishes?|movers?|moving)\b/i.test(q) && allowedToolNames.has('getBottomProducts')) {
    return [{ name: 'getBottomProducts', args: { date_from, date_to, limit } }];
  }
  if (/\b(low\s*(?:in\s*)?stock|out\s*of\s*stock)\b/i.test(q) && allowedToolNames.has('listLowStockIngredients')) {
    return [{ name: 'listLowStockIngredients', args: {} }];
  }
  if (/\b(cancellation|cancelled)\b/i.test(q) && allowedToolNames.has('getCancellationRate')) {
    return [{ name: 'getCancellationRate', args: { date_from, date_to } }];
  }
  if (/\b(peak|rush\s*hours?|time\s*of\s*day|hourly\s*sales)\b/i.test(q) && allowedToolNames.has('getHourlySales')) {
    return [{ name: 'getHourlySales', args: { date_from, date_to } }];
  }
  if (/\byesterday\b.*\bvs\b.*\btoday\b|\btoday\b.*\bvs\b.*\byesterday\b/i.test(q) && allowedToolNames.has('comparePeriods')) {
    return [{
      name: 'comparePeriods',
      args: { period1_from: today, period1_to: today, period2_from: yesterday, period2_to: yesterday },
    }];
  }
  if (/\b(sales\s*summary|how\s*much\s*did\s*we\s*sell|total\s*sales)\b/i.test(q) && allowedToolNames.has('getSalesSummary')) {
    return [{ name: 'getSalesSummary', args: { date_from, date_to } }];
  }
  if (/\b(table\s*occupancy|occupied\s*tables?|vacant\s*tables?|free\s*tables?)\b/i.test(q) && allowedToolNames.has('getTableOccupancy')) {
    return [{ name: 'getTableOccupancy', args: {} }];
  }
  if (/\b(pending\s*orders?|active\s*orders?)\b/i.test(q) && allowedToolNames.has('listOrders')) {
    return [{ name: 'listOrders', args: { status: 'PENDING', limit: 20 } }];
  }

  return [];
}

export class AIAnalystService {
  private static registry: AIModuleRegistry = createDefaultAIModuleRegistry();
  private static router: AIModuleRouter = new AIModuleRouter(AIAnalystService.registry);

  /**
   * Dependency Injection setter for custom module registry
   */
  static setRegistry(registry: AIModuleRegistry): void {
    this.registry = registry;
    this.router = new AIModuleRouter(registry);
  }

  /**
   * Dependency Injection setter for custom module router
   */
  static setRouter(router: AIModuleRouter): void {
    this.router = router;
  }

  static getRegistry(): AIModuleRegistry {
    return this.registry;
  }

  static getRouter(): AIModuleRouter {
    return this.router;
  }

  /**
   * Creates or fetches an active session for a restaurant
   */
  static async getOrCreateSession(restaurantId: string, sessionId?: string): Promise<string> {
    if (sessionId) {
      const res = await pool.query(
        `SELECT id FROM ai_chat_sessions WHERE id = $1 AND restaurant_id = $2 LIMIT 1`,
        [sessionId, restaurantId]
      );
      if (res.rows.length > 0) return res.rows[0].id;
    }

    // Create a new session
    const newSession = await pool.query(
      `INSERT INTO ai_chat_sessions (restaurant_id, title) VALUES ($1, $2) RETURNING id`,
      [restaurantId, 'Business Analysis Chat']
    );
    return newSession.rows[0].id;
  }

  /**
   * Retrieves conversation history for a session
   */
  static async getSessionMessages(sessionId: string, limit = 20) {
    const res = await pool.query(
      `SELECT id, role, content, tool_calls, tool_results, created_at
       FROM ai_chat_messages
       WHERE session_id = $1
       ORDER BY created_at ASC
       LIMIT $2`,
      [sessionId, limit]
    );

    const actionIds: string[] = [];
    for (const row of res.rows) {
      const results = Array.isArray(row.tool_results) ? row.tool_results : [];
      for (const r of results) {
        if (r?.confirmation_required && r?.action_id) {
          actionIds.push(String(r.action_id));
        }
      }
    }

    const actionStatusMap = new Map<string, { status: string; feedback?: string }>();
    if (actionIds.length > 0) {
      try {
        const actionsRes = await pool.query(
          `SELECT id, status, expires_at, preview_json, result_json
           FROM ai_pending_actions
           WHERE id = ANY($1::uuid[])`,
          [actionIds]
        );
        for (const a of actionsRes.rows) {
          let st = a.status;
          if (st === 'PENDING' && a.expires_at && new Date(a.expires_at).getTime() <= Date.now()) {
            st = 'ERROR';
          }
          const title = a.preview_json?.title || 'Operation';
          const feedback =
            st === 'EXECUTED'
              ? `${title} completed successfully.`
              : st === 'CANCELLED'
              ? `${title} was cancelled.`
              : st === 'FAILED' || st === 'ERROR'
              ? a.result_json?.error || 'This confirmation request has expired or failed.'
              : undefined;
          actionStatusMap.set(String(a.id), { status: st === 'FAILED' ? 'ERROR' : st, feedback });
        }
      } catch {
        // ignore lookup failure
      }
    }

    return res.rows.map((row) => {
      if (!Array.isArray(row.tool_results)) return row;
      const enrichedResults = row.tool_results.map((r: any) => {
        if (r?.confirmation_required && r?.action_id && actionStatusMap.has(String(r.action_id))) {
          const info = actionStatusMap.get(String(r.action_id))!;
          return {
            ...r,
            status: info.status,
            resolved_message: info.feedback,
          };
        }
        return r;
      });
      return { ...row, tool_results: enrichedResults };
    });
  }

  /**
   * Main entry point to process user chat query (non-streaming wrapper around processChatStream).
   */
  static async processChat(params: {
    restaurantId: string;
    userId?: string;
    isAdmin?: boolean;
    permissions?: string[];
    sessionId?: string;
    message: string;
  }) {
    let finalPayload: any = null;
    await this.processChatStream(params, (ev) => {
      if (ev.type === 'done') finalPayload = ev.payload;
    });
    return finalPayload;
  }

  /**
   * Streaming agentic execution pipeline emitting real-time SSE events.
   */
  static async processChatStream(
    params: {
      restaurantId: string;
      userId?: string;
      isAdmin?: boolean;
      permissions?: string[];
      sessionId?: string;
      message: string;
      signal?: AbortSignal;
    },
    emit: (event: AIStreamEvent) => void
  ) {
    const { restaurantId, message, userId = 'admin', isAdmin = true, permissions, signal } = params;
    const startTime = Date.now();

    emit({ type: 'step', id: 'understand', label: 'Understanding your request', status: 'running' });

    // Check credits before proceeding
    const credits = await AIRepository.getRestaurantAICredits(restaurantId);
    if (credits.remaining_credits <= 0 || credits.used_credits >= credits.allocated_credits) {
      const msg = 'Credits used fully. If you want more, buy credits from admin. Credits reset every month.';
      emit({ type: 'step', id: 'understand', label: 'Understanding your request', status: 'error', detail: msg });
      emit({ type: 'error', code: 'CREDITS_EXHAUSTED', message: msg });
      throw new Error(msg);
    }

    // 1. Resolve session ID, access profile, and model config in parallel
    const [sessionId, accessProfile, globalConfig, maxOutputTokens] = await Promise.all([
      this.getOrCreateSession(restaurantId, params.sessionId),
      AIAccessControlService.getAccessProfile({ restaurantId, isAdmin, permissions }),
      AIRepository.getGlobalConfig(),
      AIRepository.getMaxOutputTokens(ANALYST_REQUEST_TYPE, 10000),
    ]);

    emit({ type: 'ack', message: 'Reviewing your restaurant permissions...', sessionId });

    // 2. Save user message & load recent history in parallel
    const [, historyRes] = await Promise.all([
      pool.query(
        `INSERT INTO ai_chat_messages (session_id, restaurant_id, role, content)
         VALUES ($1, $2, 'user', $3)`,
        [sessionId, restaurantId, message]
      ),
      pool.query(
        `SELECT role, content FROM ai_chat_messages WHERE session_id = $1 ORDER BY created_at DESC LIMIT 7`,
        [sessionId]
      ),
    ]);

    const model = globalConfig.model || 'gemini-flash-latest';
    const formattedModel = model.startsWith('models/') ? model : `models/${model}`;

    let rawMsgs = historyRes.rows.reverse();
    // Ensure current user message is included at the end if the concurrent SELECT ran before INSERT committed
    const lastRow = rawMsgs[rawMsgs.length - 1];
    if (!lastRow || lastRow.role !== 'user' || lastRow.content !== message) {
      rawMsgs.push({ role: 'user', content: message });
    }
    while (rawMsgs.length > 0 && rawMsgs[0].role !== 'user') {
      rawMsgs.shift();
    }

    const contents: GeminiContent[] = rawMsgs.map(msg => ({
      role: msg.role === 'user' ? 'user' : 'model',
      parts: [{ text: msg.content }]
    }));

    const historyCharCount = contents.reduce((acc, c) => acc + (c.parts?.[0]?.text?.length || 0), 0);
    const estimatedInputTokens = Math.ceil((historyCharCount + 4000) / 4);
    const reservation = await AIRepository.atomicCheckAndReserveQuota(estimatedInputTokens);

    if (!reservation.allowed) {
      const errorMsg = 'AI Analyst is temporarily unavailable due to daily usage quota limits. Please try again later.';
      await pool.query(
        `INSERT INTO ai_chat_messages (session_id, restaurant_id, role, content) VALUES ($1, $2, 'model', $3)`,
        [sessionId, restaurantId, errorMsg]
      );
      emit({ type: 'error', code: 'QUOTA_EXCEEDED', message: errorMsg });
      const payload = { success: false, sessionId, message: errorMsg, code: 'QUOTA_EXCEEDED' };
      emit({ type: 'done', payload });
      return payload;
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error('GEMINI_API_KEY environment variable is not configured.');
    }

    const generateUrl = `https://generativelanguage.googleapis.com/v1beta/${formattedModel}:generateContent?key=${apiKey}`;

    // Subscription & RBAC Permission Filtering (AI agentNode in LangGraph handles tool/module selection directly)
    const routeStart = Date.now();
    emit({ type: 'step', id: 'understand', label: 'Understood your request', status: 'completed' });

    const allModules = this.registry.getAllModuleNames();
    const { allowed: allowedModules, locked: lockedModules } = AIAccessControlService.filterAuthorizedModules(
      allModules,
      accessProfile
    );

    const authorizedToolEntries = allowedModules.length > 0
      ? this.registry.getAuthorizedToolEntries(allowedModules, accessProfile)
      : [];
    const dynamicTools = authorizedToolEntries.length > 0
      ? [{ functionDeclarations: authorizedToolEntries.map((t) => t.declaration) }]
      : [];
    const allowedToolNames = new Set<string>(authorizedToolEntries.map((t) => t.name));
    const fastPendingToolCalls = resolveSimpleReadOnlyToolCall(message, allowedToolNames);
    const routingDurationMs = Date.now() - routeStart;

    emit({
      type: 'step',
      id: 'route',
      label: 'Reviewed your restaurant permissions',
      status: 'completed',
    });

    let finalAnswer = '';
    let executedToolCalls: Array<{ name: string; args: any; result: any }> = [];
    let pendingConfirmations: any[] = [];
    let totalOutputTokens = 0;
    let totalInputTokens = 0;

    try {
      const todayDate = new Date().toISOString().split('T')[0];
      const lockedNote = lockedModules.length > 0
        ? `\nLocked Subscription Modules (NEVER suggest or call): ${lockedModules.join(', ')}. Explain politely if the user asks for them.`
        : '';
      const dynamicSystemInstruction = `${ANALYST_SYSTEM_INSTRUCTION}\n\nCurrent Business Date / Today: ${todayDate}\nSubscription Plan: ${accessProfile.billingTier}${lockedNote}`;

      const analystGraph = createAnalystGraph({
        restaurantId,
        userId,
        sessionId,
        accessProfile,
        generateUrl,
        apiKey,
        maxOutputTokens,
        dynamicTools,
        authorizedToolEntries,
        dynamicSystemInstruction,
        systemInstructionBase: ANALYST_SYSTEM_INSTRUCTION,
        maxIterations: 5,
        registry: this.registry,
        signal,
      });

      let graphResult: any = null;
      const stream = await analystGraph.stream(
        {
          contents: [...contents],
          pendingToolCalls: fastPendingToolCalls,
          executedToolCalls: [],
          seenToolSignatures: [],
          pendingConfirmations: [],
          finalAnswer: '',
          streamedTokens: false,
          iterations: 0,
          totalInputTokens: 0,
          totalOutputTokens: 0,
        },
        {
          streamMode: ['values', 'custom'],
          signal,
          configurable: { thread_id: sessionId },
        }
      );

      for await (const [mode, chunk] of stream) {
        if (signal?.aborted) break;
        if (mode === 'custom') {
          emit(chunk as AIStreamEvent);
        } else if (mode === 'values') {
          graphResult = chunk;
        }
      }

      if (signal?.aborted) {
        const abortErr = new DOMException('Aborted', 'AbortError');
        throw abortErr;
      }

      finalAnswer = graphResult?.finalAnswer || '';
      executedToolCalls = graphResult?.executedToolCalls || [];
      pendingConfirmations = graphResult?.pendingConfirmations || [];
      totalInputTokens = graphResult?.totalInputTokens || 0;
      totalOutputTokens = graphResult?.totalOutputTokens || 0;

      if (!graphResult?.streamedTokens && finalAnswer) {
        emit({ type: 'step', id: 'report', label: 'Preparing your answer', status: 'running' });
        emit({ type: 'token', text: finalAnswer });
      }

      // Build and emit structured UI blocks
      const uiBlocks = buildUIBlocksFromToolCalls(executedToolCalls);
      if (uiBlocks.length > 0) {
        emit({ type: 'ui_blocks', blocks: uiBlocks });
      }

      emit({ type: 'step', id: 'report', label: 'Response ready', status: 'completed' });

      const responseTimeMs = Date.now() - startTime;
      const finalInputTokens = totalInputTokens || estimatedInputTokens;
      const totalTokens = finalInputTokens + totalOutputTokens;

      await Promise.all([
        pool.query(
          `INSERT INTO ai_chat_messages (session_id, restaurant_id, role, content, tool_calls, tool_results, tokens_used)
           VALUES ($1, $2, 'model', $3, $4, $5, $6)`,
          [
            sessionId,
            restaurantId,
            finalAnswer,
            JSON.stringify(executedToolCalls.map(t => ({ name: t.name, args: t.args }))),
            JSON.stringify(executedToolCalls.map(t => t.result)),
            totalTokens
          ]
        ),
        pool.query(
          `UPDATE ai_chat_sessions
           SET updated_at = CURRENT_TIMESTAMP,
               title = CASE WHEN title = 'Business Analysis Chat' THEN $1 ELSE title END
           WHERE id = $2`,
          [message.substring(0, 50), sessionId]
        ),
        AIRepository.logRequestUsage({
          restaurantId,
          requestType: ANALYST_REQUEST_TYPE,
          model,
          inputTokens: finalInputTokens,
          outputTokens: totalOutputTokens,
          totalTokens,
          status: 'SUCCESS',
          responseTimeMs
        }),
      ]);

      const payload = {
        success: true,
        sessionId,
        message: finalAnswer,
        toolCalls: executedToolCalls,
        uiBlocks,
        confirmations: pendingConfirmations,
        routing: {
          modules: allowedModules,
          lockedModules,
          primaryModule: allowedModules[0] || 'sales',
          confidence: 1,
          routingDurationMs,
          isFallback: false
        },
        tokens: {
          input: finalInputTokens,
          output: totalOutputTokens,
          total: totalTokens
        }
      };

      emit({ type: 'done', payload });
      return payload;
    } catch (err: any) {
      const responseTimeMs = Date.now() - startTime;
      const isAborted = err?.name === 'AbortError' || signal?.aborted;
      if (isAborted) {
        const usedInput = totalInputTokens || 0;
        await AIRepository.logRequestUsage({
          restaurantId,
          requestType: ANALYST_REQUEST_TYPE,
          model,
          inputTokens: usedInput,
          outputTokens: totalOutputTokens,
          totalTokens: usedInput + totalOutputTokens,
          status: 'ERROR',
          errorCode: 'ABORTED',
          errorMessage: 'Client disconnected or request aborted',
          responseTimeMs,
        }).catch(() => {});
        return { success: false, sessionId, message: 'Request aborted', code: 'ABORTED' };
      }

      const classified = classifyAIError(err);
      console.error('AI Analyst processChat error:', err);
      const finalInputTokens = totalInputTokens || estimatedInputTokens;

      await AIRepository.logRequestUsage({
        restaurantId,
        requestType: ANALYST_REQUEST_TYPE,
        model,
        inputTokens: finalInputTokens,
        outputTokens: 0,
        totalTokens: finalInputTokens,
        status: 'ERROR',
        errorCode: classified.code,
        errorMessage: err.message || 'Chat processing error',
        responseTimeMs
      });

      await pool.query(
        `INSERT INTO ai_chat_messages (session_id, restaurant_id, role, content) VALUES ($1, $2, 'model', $3)`,
        [sessionId, restaurantId, classified.userMessage]
      );

      emit({ type: 'error', code: classified.code, message: classified.userMessage });
      const payload = {
        success: false,
        sessionId,
        message: classified.userMessage,
        code: classified.code,
      };
      emit({ type: 'done', payload });
      return payload;
    }
  }
}
