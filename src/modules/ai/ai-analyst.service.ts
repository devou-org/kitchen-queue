import { pool } from '@/lib/db';
import { AIRepository } from './ai.repository';
import { AIService, GeminiContent } from './ai.service';
import { AIModuleRegistry, createDefaultAIModuleRegistry } from './registry/ai-module.registry';
import { AIModuleRouter } from './router/ai-module.router';
import { AIAccessControlService } from './security/ai-access-control.service';
import { classifyAIError } from './errors/ai-error-handler';
import { buildUIBlocksFromToolCalls, AIUIBlock } from './ui/ai-ui-builder';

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
   NEVER call mutating tools (createProduct, updateProduct, deleteProduct, updateIngredientStock) for read-only, analytical, or general questions. Only call them when the user explicitly asks to create, add, update, change, rename, or delete a specific item.

3. Table Analytics & Session Rules:
   - Use table analytics tools (getTableOccupancy, getTableTurnover, getAverageTableTurnTime, getTableUtilization, getTableUsageByHour, getTablePerformance, getTopTablesByRevenue, getBottomTablesByRevenue, getTableCapacityPerformance, getRevenuePerTableHour) for queries regarding table performance, turnover, occupancy, seat utilization, and revenue per table hour.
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
    return res.rows;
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
    },
    emit: (event: AIStreamEvent) => void
  ) {
    const { restaurantId, message, userId = 'admin', isAdmin = true, permissions } = params;
    const startTime = Date.now();

    emit({ type: 'ack', message: 'Understanding your request...' });
    emit({ type: 'step', id: 'understand', label: 'Understanding your request', status: 'running' });

    // Check credits before proceeding
    const credits = await AIRepository.getRestaurantAICredits(restaurantId);
    if (credits.remaining_credits <= 0 || credits.used_credits >= credits.allocated_credits) {
      const msg = 'Credits used fully. If you want more, buy credits from admin. Credits reset every month.';
      emit({ type: 'step', id: 'understand', label: 'Understanding your request', status: 'error', detail: msg });
      emit({ type: 'error', code: 'CREDITS_EXHAUSTED', message: msg });
      throw new Error(msg);
    }

    // 1. Resolve session ID & Access Profile
    const [sessionId, accessProfile] = await Promise.all([
      this.getOrCreateSession(restaurantId, params.sessionId),
      AIAccessControlService.getAccessProfile({ restaurantId, isAdmin, permissions }),
    ]);

    emit({ type: 'ack', message: 'Analyzing restaurant permissions & modules...', sessionId });

    // 2. Save user message to database
    await pool.query(
      `INSERT INTO ai_chat_messages (session_id, restaurant_id, role, content)
       VALUES ($1, $2, 'user', $3)`,
      [sessionId, restaurantId, message]
    );

    const globalConfig = await AIRepository.getGlobalConfig();
    const model = globalConfig.model || 'gemini-flash-latest';
    const formattedModel = model.startsWith('models/') ? model : `models/${model}`;
    const maxOutputTokens = await AIRepository.getMaxOutputTokens(ANALYST_REQUEST_TYPE, 10000);

    const historyRes = await pool.query(
      `SELECT role, content FROM ai_chat_messages WHERE session_id = $1 ORDER BY created_at DESC LIMIT 8`,
      [sessionId]
    );

    let rawMsgs = historyRes.rows.reverse();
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

    // Intent-Based Module Routing + Subscription Filtering
    emit({ type: 'step', id: 'understand', label: 'Understanding your request', status: 'completed' });
    emit({ type: 'step', id: 'route', label: 'Checking available tools & subscription', status: 'running' });

    const routingResult = await this.router.resolveModules(message, historyRes.rows);
    const { allowed: allowedModules, locked: lockedModules } = AIAccessControlService.filterAuthorizedModules(
      routingResult.selectedModules,
      accessProfile
    );

    const MUTATING_TOOLS = new Set(['createProduct', 'updateProduct', 'deleteProduct', 'createCategory', 'deleteCategory', 'updateIngredientStock']);
    const hasMutationIntent = /\b(add|create|new|update|change|edit|modify|set|move|rename|delete|remove|deactivate|adjust|restock|increment|decrement|increase|decrease|reduce|raise|lower|replenish|deduct|bump|refill|make)\b/i.test(message);

    const rawDeclarations = this.registry.getDeclarationsForModules(
      allowedModules.length > 0 ? allowedModules : ['sales']
    );
    const filteredDeclarations = rawDeclarations
      .map(group => ({
        functionDeclarations: hasMutationIntent
          ? group.functionDeclarations
          : group.functionDeclarations.filter((d: any) => !MUTATING_TOOLS.has(d.name)),
      }))
      .filter(group => group.functionDeclarations.length > 0);

    const dynamicTools = filteredDeclarations.length > 0
      ? filteredDeclarations
      : this.registry.getDeclarationsForModules(['sales']);

    emit({
      type: 'step',
      id: 'route',
      label: 'Checking available tools & subscription',
      status: 'completed',
      detail: allowedModules.join(', '),
    });

    let currentContents = [...contents];
    let finalAnswer = '';
    const executedToolCalls: Array<{ name: string; args: any; result: any }> = [];
    const seenToolSignatures = new Set<string>();
    const pendingConfirmations: any[] = [];
    let totalOutputTokens = 0;
    let totalInputTokens = 0;
    let iterations = 0;
    const maxIterations = 5;

    try {
      while (iterations < maxIterations) {
        iterations++;

        const todayDate = new Date().toISOString().split('T')[0];
        const lockedNote = lockedModules.length > 0
          ? `\nLocked Subscription Modules (NEVER suggest or call): ${lockedModules.join(', ')}. Explain politely if the user asks for them.`
          : '';
        const dynamicSystemInstruction = `${ANALYST_SYSTEM_INSTRUCTION}\n\nCurrent Business Date / Today: ${todayDate}\nSubscription Plan: ${accessProfile.billingTier}${lockedNote}`;

        const requestBody: any = {
          contents: currentContents,
          systemInstruction: { parts: [{ text: dynamicSystemInstruction }] },
          tools: dynamicTools,
          generationConfig: { maxOutputTokens, temperature: 0.2 }
        };

        let response: Response | null = null;
        let retries = 0;
        const maxRetries = 3;

        while (retries <= maxRetries) {
          response = await fetch(generateUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(requestBody)
          });
          if (response.ok) break;
          if ((response.status === 503 || response.status === 429) && retries < maxRetries) {
            retries++;
            await new Promise(r => setTimeout(r, 1000 * retries));
          } else {
            break;
          }
        }

        if (!response || !response.ok) {
          const errText = response ? await response.text() : 'No response';
          throw new Error(`Gemini API returned status ${response?.status}: ${errText}`);
        }

        const resJson = await response.json();
        const usage = resJson.usageMetadata || {};
        if (usage.promptTokenCount) totalInputTokens += usage.promptTokenCount;
        if (usage.candidatesTokenCount) totalOutputTokens += usage.candidatesTokenCount;

        const candidate = resJson.candidates?.[0];
        const parts = candidate?.content?.parts || [];
        const functionCallParts = parts.filter((p: any) => p.functionCall);

        if (functionCallParts.length > 0) {
          // Filter out identical tool calls already executed in previous turns
          const freshCallParts = functionCallParts.filter((part: any) => {
            const sig = `${part.functionCall.name}::${JSON.stringify(part.functionCall.args || {})}`;
            return !seenToolSignatures.has(sig);
          });

          if (freshCallParts.length === 0) {
            // Gemini repeated the exact same tool call(s); break and synthesize final answer
            break;
          }

          const toolResults = await Promise.all(
            freshCallParts.map(async (part: any, idx: number) => {
              const { name, args } = part.functionCall;
              seenToolSignatures.add(`${name}::${JSON.stringify(args || {})}`);
              const stepId = `tool-${iterations}-${idx}-${name}`;
              emit({ type: 'step', id: stepId, label: `Running ${name}`, status: 'running' });

              try {
                const timeoutPromise = new Promise((_, reject) =>
                  setTimeout(() => reject(new Error(`Tool ${name} execution timed out`)), 4500)
                );

                const rawResult = await Promise.race([
                  this.registry.executeTool(name, args || {}, {
                    restaurantId,
                    userId,
                    sessionId,
                    accessProfile,
                  }),
                  timeoutPromise,
                ]);

                const formattedResult = (typeof rawResult === 'object' && rawResult !== null && !Array.isArray(rawResult))
                  ? rawResult
                  : { result: rawResult };

                if (formattedResult?.confirmation_required) {
                  pendingConfirmations.push(formattedResult);
                  emit({ type: 'confirmation', data: formattedResult });
                }

                emit({ type: 'step', id: stepId, label: `Completed ${name}`, status: 'completed' });
                return { name, args, success: true, result: formattedResult };
              } catch (toolErr: any) {
                const classified = classifyAIError(toolErr);
                emit({ type: 'step', id: stepId, label: `${name} failed`, status: 'error', detail: classified.userMessage });
                return {
                  name,
                  args,
                  success: false,
                  result: { success: false, code: classified.code, error: classified.userMessage },
                };
              }
            })
          );

          toolResults.forEach(tr => {
            executedToolCalls.push({ name: tr.name, args: tr.args, result: tr.result });
          });

          currentContents.push(candidate.content);
          currentContents.push({
            role: 'user',
            parts: toolResults.map(tr => ({
              functionResponse: {
                name: tr.name,
                response: (typeof tr.result === 'object' && tr.result !== null && !Array.isArray(tr.result))
                  ? tr.result
                  : { result: tr.result },
              },
            })),
          });
          continue;
        }

        finalAnswer = parts.map((p: any) => p.text || '').join('');
        break;
      }

      if (!finalAnswer && executedToolCalls.length > 0) {
        if (pendingConfirmations.length > 0) {
          finalAnswer = 'Please review and confirm the requested operation below.';
        } else {
          try {
            const synthRes = await fetch(generateUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                contents: [
                  ...currentContents,
                  {
                    role: 'user',
                    parts: [{ text: 'Provide a concise, direct summary of the tool results above to answer the user.' }],
                  },
                ],
                systemInstruction: { parts: [{ text: ANALYST_SYSTEM_INSTRUCTION }] },
                generationConfig: { maxOutputTokens, temperature: 0.2 },
              }),
            });
            if (synthRes.ok) {
              const synthJson = await synthRes.json();
              const textParts = synthJson.candidates?.[0]?.content?.parts?.map((p: any) => p.text || '').join('');
              if (textParts) finalAnswer = textParts;
            }
          } catch {}
          if (!finalAnswer) {
            finalAnswer = 'Completed analysis using verified restaurant data.';
          }
        }
      }

      emit({ type: 'step', id: 'report', label: 'Preparing your report', status: 'running' });

      // Stream response text progressively
      const words = finalAnswer.split(/(\s+)/);
      const chunkSize = 8;
      for (let i = 0; i < words.length; i += chunkSize) {
        emit({ type: 'token', text: words.slice(i, i + chunkSize).join('') });
      }

      // Build and emit structured UI blocks
      const uiBlocks = buildUIBlocksFromToolCalls(executedToolCalls);
      if (uiBlocks.length > 0) {
        emit({ type: 'ui_blocks', blocks: uiBlocks });
      }

      emit({ type: 'step', id: 'report', label: 'Analysis completed', status: 'completed' });

      const responseTimeMs = Date.now() - startTime;
      const finalInputTokens = totalInputTokens || estimatedInputTokens;
      const totalTokens = finalInputTokens + totalOutputTokens;

      await pool.query(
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
      );

      await pool.query(
        `UPDATE ai_chat_sessions
         SET updated_at = CURRENT_TIMESTAMP,
             title = CASE WHEN title = 'Business Analysis Chat' THEN $1 ELSE title END
         WHERE id = $2`,
        [message.substring(0, 50), sessionId]
      );

      await AIRepository.logRequestUsage({
        restaurantId,
        requestType: ANALYST_REQUEST_TYPE,
        model,
        inputTokens: finalInputTokens,
        outputTokens: totalOutputTokens,
        totalTokens,
        status: 'SUCCESS',
        responseTimeMs
      });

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
          primaryModule: routingResult.primaryModule,
          confidence: routingResult.confidence,
          routingDurationMs: routingResult.routingDurationMs,
          isFallback: routingResult.isFallback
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
