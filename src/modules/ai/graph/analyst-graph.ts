import { Annotation, END, START, StateGraph, LangGraphRunnableConfig } from '@langchain/langgraph';
import type { GeminiContent } from '../ai.service';
import type { AIToolEntry } from '../modules/ai-module.interface';
import type { AIModuleRegistry } from '../registry/ai-module.registry';
import type { RestaurantAccessProfile } from '../security/ai-access-control.service';
import { AIToolSelectorService, SEARCH_TOOLS_DECLARATION } from '../services/ai-tool-selector.service';
import { classifyAIError } from '../errors/ai-error-handler';
import type { AIStreamEvent } from '../ai-analyst.service';
import { postgresCheckpointer } from './postgres-checkpointer';

export interface ExecutedToolCall {
  name: string;
  args: any;
  result: any;
}

export interface PendingToolCall {
  name: string;
  args: Record<string, any>;
}

const MUTATING_TOOLS = new Set([
  'createProduct',
  'updateProduct',
  'deleteProduct',
  'createCategory',
  'deleteCategory',
  'updateIngredientStock',
  'createExpense',
  'deleteExpense',
]);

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

function getToolTimeoutMs(name: string): number {
  return HEAVY_ANALYTICS_TOOLS.has(name) ? 12000 : 5500;
}

const TOOL_USER_LABELS: Record<string, { running: string; completed: string; failed: string }> = {
  // Sales
  getSalesSummary: { running: 'Fetching sales summary', completed: 'Fetched sales summary', failed: 'Could not fetch sales summary' },
  getSalesTrend: { running: 'Analyzing sales trends', completed: 'Analyzed sales trends', failed: 'Could not analyze sales trends' },
  getHourlySales: { running: 'Checking hourly sales', completed: 'Checked hourly sales', failed: 'Could not check hourly sales' },
  getTopProducts: { running: 'Finding top-selling items', completed: 'Found top-selling items', failed: 'Could not find top-selling items' },
  getBottomProducts: { running: 'Finding slowest-moving items', completed: 'Found slowest-moving items', failed: 'Could not find slowest-moving items' },
  getCategoryPerformance: { running: 'Reviewing category performance', completed: 'Reviewed category performance', failed: 'Could not review category performance' },
  getAverageOrderValue: { running: 'Calculating average order value', completed: 'Calculated average order value', failed: 'Could not calculate average order value' },
  getCancellationRate: { running: 'Checking order cancellations', completed: 'Checked order cancellations', failed: 'Could not check order cancellations' },
  comparePeriods: { running: 'Comparing periods', completed: 'Compared periods', failed: 'Could not compare periods' },
  // Products & Categories
  listProducts: { running: 'Looking up menu items', completed: 'Looked up menu items', failed: 'Could not look up menu items' },
  createProduct: { running: 'Preparing new menu item', completed: 'Prepared new menu item', failed: 'Could not prepare new menu item' },
  updateProduct: { running: 'Preparing menu item update', completed: 'Prepared menu item update', failed: 'Could not prepare menu item update' },
  deleteProduct: { running: 'Preparing menu item removal', completed: 'Prepared menu item removal', failed: 'Could not prepare menu item removal' },
  listCategories: { running: 'Looking up menu categories', completed: 'Looked up menu categories', failed: 'Could not look up menu categories' },
  createCategory: { running: 'Preparing new category', completed: 'Prepared new category', failed: 'Could not prepare new category' },
  deleteCategory: { running: 'Preparing category removal', completed: 'Prepared category removal', failed: 'Could not prepare category removal' },
  // Orders
  listOrders: { running: 'Checking recent orders', completed: 'Checked recent orders', failed: 'Could not check recent orders' },
  getOrderStatus: { running: 'Checking order status', completed: 'Checked order status', failed: 'Could not check order status' },
  // Inventory
  getInventorySummary: { running: 'Checking inventory levels', completed: 'Checked inventory levels', failed: 'Could not check inventory levels' },
  listLowStockIngredients: { running: 'Checking low-stock ingredients', completed: 'Checked low-stock ingredients', failed: 'Could not check low-stock ingredients' },
  updateIngredientStock: { running: 'Preparing stock update', completed: 'Prepared stock update', failed: 'Could not prepare stock update' },
  // Finance
  getFinanceSummary: { running: 'Reviewing financial summary', completed: 'Reviewed financial summary', failed: 'Could not review financial summary' },
  listFinanceTransactions: { running: 'Checking finance ledger', completed: 'Checked finance ledger', failed: 'Could not check finance ledger' },
  getTillReconciliation: { running: 'Checking cash till reconciliation', completed: 'Checked cash till reconciliation', failed: 'Could not check cash till reconciliation' },
  createExpense: { running: 'Preparing expense entry', completed: 'Prepared expense entry', failed: 'Could not prepare expense entry' },
  deleteExpense: { running: 'Preparing expense removal', completed: 'Prepared expense removal', failed: 'Could not prepare expense removal' },
  // Tables
  getTableOccupancy: { running: 'Checking table occupancy', completed: 'Checked table occupancy', failed: 'Could not check table occupancy' },
  getTableTurnover: { running: 'Analyzing table turnover', completed: 'Analyzed table turnover', failed: 'Could not analyze table turnover' },
  getAverageTableTurnTime: { running: 'Calculating table turn time', completed: 'Calculated table turn time', failed: 'Could not calculate table turn time' },
  getTableUtilization: { running: 'Reviewing table utilization', completed: 'Reviewed table utilization', failed: 'Could not review table utilization' },
  getTableUsageByHour: { running: 'Checking hourly table usage', completed: 'Checked hourly table usage', failed: 'Could not check hourly table usage' },
  getTablePerformance: { running: 'Reviewing table performance', completed: 'Reviewed table performance', failed: 'Could not review table performance' },
  getTableOperationsInsights: { running: 'Analyzing table & occupancy timing', completed: 'Analyzed table & occupancy timing', failed: 'Could not analyze table timing' },
  getOrderAndKitchenTimingAnalytics: { running: 'Analyzing order & kitchen timing', completed: 'Analyzed order & kitchen timing', failed: 'Could not analyze order timing' },
  getTopTablesByRevenue: { running: 'Finding top-earning tables', completed: 'Found top-earning tables', failed: 'Could not find top-earning tables' },
  getBottomTablesByRevenue: { running: 'Finding lowest-earning tables', completed: 'Found lowest-earning tables', failed: 'Could not find lowest-earning tables' },
  getTableCapacityPerformance: { running: 'Checking seating efficiency', completed: 'Checked seating efficiency', failed: 'Could not check seating efficiency' },
  getRevenuePerTableHour: { running: 'Calculating revenue per table hour', completed: 'Calculated revenue per table hour', failed: 'Could not calculate revenue per table hour' },
  // Knowledge & External
  searchRestaurantKnowledge: { running: 'Checking restaurant details', completed: 'Checked restaurant details', failed: 'Could not check restaurant details' },
  getHolidays: { running: 'Checking upcoming holidays', completed: 'Checked upcoming holidays', failed: 'Could not check upcoming holidays' },
  getWeather: { running: 'Checking weather forecast', completed: 'Checked weather forecast', failed: 'Could not check weather forecast' },
};

function getFriendlyToolLabel(name: string, phase: 'running' | 'completed' | 'failed'): string {
  const entry = TOOL_USER_LABELS[name];
  if (entry) return entry[phase];
  if (phase === 'running') return 'Checking restaurant data';
  if (phase === 'completed') return 'Checked restaurant data';
  return 'Could not retrieve data';
}

export const AnalystGraphAnnotation = Annotation.Root({
  contents: Annotation<GeminiContent[]>({
    reducer: (_, next) => next,
    default: () => [],
  }),
  pendingToolCalls: Annotation<PendingToolCall[]>({
    reducer: (_, next) => next,
    default: () => [],
  }),
  executedToolCalls: Annotation<ExecutedToolCall[]>({
    reducer: (_, next) => next,
    default: () => [],
  }),
  seenToolSignatures: Annotation<string[]>({
    reducer: (_, next) => next,
    default: () => [],
  }),
  stickyTools: Annotation<string[]>({
    reducer: (prev, next) => Array.from(new Set([...(prev || []), ...(next || [])])),
    default: () => [],
  }),
  pendingConfirmations: Annotation<any[]>({
    reducer: (_, next) => next,
    default: () => [],
  }),
  finalAnswer: Annotation<string>({
    reducer: (_, next) => next,
    default: () => '',
  }),
  streamedTokens: Annotation<boolean>({
    reducer: (_, next) => next,
    default: () => false,
  }),
  iterations: Annotation<number>({
    reducer: (_, next) => next,
    default: () => 0,
  }),
  totalInputTokens: Annotation<number>({
    reducer: (_, next) => next,
    default: () => 0,
  }),
  totalOutputTokens: Annotation<number>({
    reducer: (_, next) => next,
    default: () => 0,
  }),
});

export type AnalystGraphState = typeof AnalystGraphAnnotation.State;

export interface AnalystGraphContext {
  restaurantId: string;
  userId: string;
  sessionId: string;
  accessProfile: RestaurantAccessProfile;
  generateUrl: string;
  apiKey?: string;
  maxOutputTokens: number;
  dynamicTools: any[];
  authorizedToolEntries: AIToolEntry[];
  dynamicSystemInstruction: string;
  systemInstructionBase: string;
  maxIterations?: number;
  registry: AIModuleRegistry;
  signal?: AbortSignal;
}

function buildToolSelectionQuery(contents: GeminiContent[], stickyTools: string[]): string {
  const userTextTurns: string[] = [];
  for (const msg of contents) {
    if (msg.role !== 'user') continue;
    const text = (msg.parts || [])
      .map((p: any) => (typeof p.text === 'string' ? p.text : ''))
      .filter(Boolean)
      .join(' ')
      .trim();
    if (text) userTextTurns.push(text);
  }
  const lastMsg = userTextTurns[userTextTurns.length - 1] || '';
  const prevMsg = userTextTurns.length > 1 ? userTextTurns[userTextTurns.length - 2] : '';
  const parts = [lastMsg];
  if (prevMsg) parts.push(`Previous question: ${prevMsg}`);
  if (stickyTools.length > 0) parts.push(`Recent tools: ${stickyTools.join(', ')}`);
  return parts.filter(Boolean).join(' | ');
}

function toStreamUrl(generateUrl: string): string {
  return generateUrl.replace(':generateContent', ':streamGenerateContent') + '&alt=sse';
}

function getRetryDelayMs(retryAfterHeader: string | null, attempt: number): number {
  if (retryAfterHeader) {
    const secs = Number(retryAfterHeader);
    if (!Number.isNaN(secs) && secs > 0) {
      return Math.min(10000, secs * 1000);
    }
    const dateMs = Date.parse(retryAfterHeader);
    if (!Number.isNaN(dateMs)) {
      return Math.min(10000, Math.max(250, dateMs - Date.now()));
    }
  }
  const base = Math.min(8000, 500 * Math.pow(2, attempt));
  const jitter = Math.floor(Math.random() * 250);
  return base + jitter;
}

async function fetchGeminiStreamWithRetry(
  generateUrl: string,
  body: any,
  onTextToken?: (text: string) => void,
  signal?: AbortSignal,
  maxRetries = 3
): Promise<{
  text: string;
  functionCallParts: any[];
  rawParts: any[];
  promptTokenCount: number;
  candidatesTokenCount: number;
}> {
  const streamUrl = toStreamUrl(generateUrl);
  let response: Response | null = null;
  let lastError: any = null;
  let requestBody = body;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    try {
      response = await fetch(streamUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody),
        signal,
      });

      if (response.ok) break;

      if (
        response.status === 400 &&
        requestBody?.generationConfig?.thinkingConfig &&
        attempt < maxRetries
      ) {
        const { thinkingConfig: _removed, ...restGen } = requestBody.generationConfig;
        requestBody = { ...requestBody, generationConfig: restGen };
        continue;
      }

      if ((response.status === 503 || response.status === 429) && attempt < maxRetries) {
        const delayMs = getRetryDelayMs(response.headers.get('retry-after'), attempt);
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }
      break;
    } catch (err: any) {
      if (err?.name === 'AbortError' || signal?.aborted) {
        throw err;
      }
      lastError = err;
      if (attempt < maxRetries) {
        const delayMs = getRetryDelayMs(null, attempt);
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }
      throw err;
    }
  }

  if (!response) {
    throw lastError || new Error('Gemini API request failed with no response.');
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => 'Unknown error');
    throw new Error(`Gemini API returned status ${response.status}: ${errText}`);
  }

  if (!response.body) {
    throw new Error('Gemini SSE stream returned no body.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const t0 = Date.now();
  let ttft = 0;
  let buffer = '';
  let fullText = '';
  const functionCallParts: any[] = [];
  const rawParts: any[] = [];
  let promptTokenCount = 0;
  let candidatesTokenCount = 0;

  while (true) {
    if (signal?.aborted) {
      await reader.cancel().catch(() => {});
      throw new DOMException('Aborted', 'AbortError');
    }

    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const jsonStr = trimmed.slice(5).trim();
      if (!jsonStr || jsonStr === '[DONE]') continue;

      try {
        const chunkJson = JSON.parse(jsonStr);
        const usage = chunkJson.usageMetadata;
        if (usage?.promptTokenCount) promptTokenCount = usage.promptTokenCount;
        if (usage?.candidatesTokenCount) candidatesTokenCount = usage.candidatesTokenCount;

        const parts = chunkJson.candidates?.[0]?.content?.parts || [];
        for (const p of parts) {
          if (p.thought) continue;
          if (!ttft) ttft = Date.now() - t0;
          rawParts.push(p);
          if (p.functionCall) {
            functionCallParts.push(p);
          } else if (typeof p.text === 'string' && p.text.length > 0) {
            fullText += p.text;
            onTextToken?.(p.text);
          }
        }
      } catch {
        // Ignore partial/malformed SSE chunk
      }
    }
  }

  console.log(
    `[gemini] ttft=${ttft}ms total=${Date.now() - t0}ms prompt=${promptTokenCount} out=${candidatesTokenCount}`
  );

  return {
    text: fullText,
    functionCallParts,
    rawParts,
    promptTokenCount,
    candidatesTokenCount,
  };
}

/**
 * Builds and compiles a LangGraph.js StateGraph for the Qdine AI Analyst
 * multi-turn Gemini streaming, tool execution, deduplication, and synthesis workflow.
 */
export function createAnalystGraph(ctx: AnalystGraphContext) {
  const maxIterations = ctx.maxIterations ?? 5;

  const emitCustom = (config: LangGraphRunnableConfig | undefined, event: AIStreamEvent) => {
    config?.writer?.(event);
  };

  const agentNode = async (
    state: AnalystGraphState,
    config?: LangGraphRunnableConfig
  ): Promise<Partial<AnalystGraphState>> => {
    const nextIteration = state.iterations + 1;
    let didStreamTokens = state.streamedTokens;
    const planStepId = `plan-${nextIteration}`;
    if (nextIteration === 1) {
      emitCustom(config, { type: 'step', id: planStepId, label: 'Analyzing your question', status: 'running' });
    }

    let currentSticky = [...(state.stickyTools || [])];
    let currentContents = [...state.contents];
    let totalInputTokens = state.totalInputTokens;
    let totalOutputTokens = state.totalOutputTokens;

    const buildToolsPayload = async (queryText: string) => {
      if (!ctx.authorizedToolEntries || ctx.authorizedToolEntries.length === 0) {
        return [] as any[];
      }
      const selection = await AIToolSelectorService.selectTools(
        queryText,
        ctx.authorizedToolEntries,
        {
          k: 12,
          stickyTools: currentSticky,
          apiKey: ctx.apiKey,
          signal: ctx.signal,
        }
      );
      const decls = selection.tools.map((t) => t.declaration);
      if (decls.length > 0 && ctx.authorizedToolEntries.length > decls.length) {
        decls.push(SEARCH_TOOLS_DECLARATION);
      }
      return decls.length > 0 ? [{ functionDeclarations: decls }] : [];
    };

    const selectionQuery = buildToolSelectionQuery(currentContents, currentSticky);
    let selectedToolsPayload = await buildToolsPayload(selectionQuery);

    const callAgent = async (contentsToSend: GeminiContent[], toolsToSend: any[]) => {
      const reqBody: any = {
        contents: contentsToSend,
        systemInstruction: { parts: [{ text: ctx.dynamicSystemInstruction }] },
        generationConfig: {
          maxOutputTokens: ctx.maxOutputTokens,
          temperature: 0.2,
          thinkingConfig: { thinkingBudget: 0 },
        },
      };
      if (toolsToSend.length > 0) {
        reqBody.tools = toolsToSend;
      }

      return fetchGeminiStreamWithRetry(
        ctx.generateUrl,
        reqBody,
        (tokenText) => {
          if (nextIteration === 1) {
            emitCustom(config, { type: 'step', id: planStepId, label: 'Analyzed your question', status: 'completed' });
          }
          if (!didStreamTokens) {
            emitCustom(config, { type: 'step', id: 'report', label: 'Preparing your answer', status: 'running' });
            didStreamTokens = true;
          }
          emitCustom(config, { type: 'token', text: tokenText });
        },
        ctx.signal
      );
    };

    let result = await callAgent(currentContents, selectedToolsPayload);
    totalInputTokens += result.promptTokenCount;
    totalOutputTokens += result.candidatesTokenCount;

    // Optional search_tools fallback if the model found no suitable tool in the shortlist
    const searchCallPart = result.functionCallParts.find((p: any) => p.functionCall?.name === 'search_tools');
    if (searchCallPart && ctx.authorizedToolEntries.length > 0) {
      const searchQuery = String(searchCallPart.functionCall?.args?.query || selectionQuery);
      const discovered = await AIToolSelectorService.selectTools(
        searchQuery,
        ctx.authorizedToolEntries,
        { k: 8, stickyTools: currentSticky, apiKey: ctx.apiKey, signal: ctx.signal }
      );
      currentSticky = Array.from(new Set([...currentSticky, ...discovered.selectedNames]));
      currentContents = [
        ...currentContents,
        { role: 'model', parts: [searchCallPart] },
        {
          role: 'user',
          parts: [
            {
              functionResponse: {
                name: 'search_tools',
                response: {
                  matched_tools: discovered.tools.map((t) => ({
                    name: t.name,
                    module: t.module,
                    description: t.declaration?.description || '',
                  })),
                },
              },
            },
          ],
        },
      ];
      selectedToolsPayload = await buildToolsPayload(`${selectionQuery} | ${searchQuery}`);
      result = await callAgent(currentContents, selectedToolsPayload);
      totalInputTokens += result.promptTokenCount;
      totalOutputTokens += result.candidatesTokenCount;
    }

    if (nextIteration === 1) {
      emitCustom(config, { type: 'step', id: planStepId, label: 'Analyzed your question', status: 'completed' });
    }

    const nonSearchCalls = result.functionCallParts.filter((p: any) => p.functionCall?.name !== 'search_tools');

    if (nonSearchCalls.length > 0) {
      const seenSet = new Set(state.seenToolSignatures);
      const freshCalls: PendingToolCall[] = [];

      for (const part of nonSearchCalls) {
        const name = part.functionCall.name;
        const args = part.functionCall.args || {};
        const sig = `${name}::${JSON.stringify(args)}`;
        if (!seenSet.has(sig)) {
          freshCalls.push({ name, args });
        }
      }

      if (freshCalls.length === 0) {
        return {
          iterations: nextIteration,
          pendingToolCalls: [],
          stickyTools: currentSticky,
          streamedTokens: didStreamTokens,
          totalInputTokens,
          totalOutputTokens,
        };
      }

      const updatedSticky = Array.from(new Set([...currentSticky, ...freshCalls.map((c) => c.name)]));
      return {
        iterations: nextIteration,
        contents: [
          ...currentContents,
          { role: 'model', parts: nonSearchCalls },
        ],
        pendingToolCalls: freshCalls,
        stickyTools: updatedSticky,
        streamedTokens: didStreamTokens,
        totalInputTokens,
        totalOutputTokens,
      };
    }

    return {
      iterations: nextIteration,
      finalAnswer: result.text,
      pendingToolCalls: [],
      stickyTools: currentSticky,
      streamedTokens: didStreamTokens,
      totalInputTokens,
      totalOutputTokens,
    };
  };

  const toolsNode = async (
    state: AnalystGraphState,
    config?: LangGraphRunnableConfig
  ): Promise<Partial<AnalystGraphState>> => {
    let nextSignatures = [...state.seenToolSignatures];
    const newConfirmations = [...state.pendingConfirmations];
    let hasMutationInBatch = false;

    const toolResults = await Promise.all(
      state.pendingToolCalls.map(async (call, idx) => {
        const { name, args } = call;
        if (MUTATING_TOOLS.has(name)) {
          hasMutationInBatch = true;
        }
        nextSignatures.push(`${name}::${JSON.stringify(args || {})}`);
        const stepId = `tool-${state.iterations}-${idx}-${name}`;
        emitCustom(config, { type: 'step', id: stepId, label: getFriendlyToolLabel(name, 'running'), status: 'running' });

        const timeoutMs = getToolTimeoutMs(name);
        let timerId: ReturnType<typeof setTimeout> | undefined;

        try {
          const timeoutPromise = new Promise<never>((_, reject) => {
            timerId = setTimeout(
              () => reject(new Error(`TOOL_TIMEOUT:${name}:${timeoutMs}`)),
              timeoutMs
            );
          });

          const rawResult = await Promise.race([
            ctx.registry.executeTool(name, args || {}, {
              restaurantId: ctx.restaurantId,
              userId: ctx.userId,
              sessionId: ctx.sessionId,
              accessProfile: ctx.accessProfile,
            }),
            timeoutPromise,
          ]);

          const formattedResult =
            typeof rawResult === 'object' && rawResult !== null && !Array.isArray(rawResult)
              ? rawResult
              : { result: rawResult };

          if (formattedResult?.confirmation_required) {
            newConfirmations.push(formattedResult);
            emitCustom(config, { type: 'confirmation', data: formattedResult });
          }

          emitCustom(config, { type: 'step', id: stepId, label: getFriendlyToolLabel(name, 'completed'), status: 'completed' });
          return { name, args, success: true, result: formattedResult };
        } catch (toolErr: any) {
          const isTimeout = String(toolErr?.message || '').startsWith('TOOL_TIMEOUT:');
          const classified = classifyAIError(toolErr);
          const errorMsg = isTimeout
            ? 'Tool timed out; data unavailable. Do not retry the same call.'
            : classified.userMessage;

          emitCustom(config, {
            type: 'step',
            id: stepId,
            label: getFriendlyToolLabel(name, 'failed'),
            status: 'error',
            detail: errorMsg,
          });
          return {
            name,
            args,
            success: false,
            result: {
              success: false,
              code: isTimeout ? 'TIMEOUT' : classified.code,
              error: errorMsg,
            },
          };
        } finally {
          if (timerId) clearTimeout(timerId);
        }
      })
    );

    // Invalidate read-only dedup cache if a mutation occurred in this batch
    if (hasMutationInBatch) {
      nextSignatures = nextSignatures.filter((sig) => {
        const toolName = sig.split('::')[0];
        return MUTATING_TOOLS.has(toolName);
      });
    }

    const updatedExecuted = [
      ...state.executedToolCalls,
      ...toolResults.map((tr) => ({ name: tr.name, args: tr.args, result: tr.result })),
    ];

    const functionResponseMessage: GeminiContent = {
      role: 'user',
      parts: toolResults.map((tr) => ({
        functionResponse: {
          name: tr.name,
          response:
            typeof tr.result === 'object' && tr.result !== null && !Array.isArray(tr.result)
              ? tr.result
              : { result: tr.result },
        },
      })),
    };

    const syntheticModelTurn: GeminiContent[] =
      state.iterations === 0
        ? [{
            role: 'model',
            parts: state.pendingToolCalls.map((c) => ({
              functionCall: { name: c.name, args: c.args || {} },
            })),
          }]
        : [];

    return {
      contents: [...state.contents, ...syntheticModelTurn, functionResponseMessage],
      pendingToolCalls: [],
      executedToolCalls: updatedExecuted,
      seenToolSignatures: nextSignatures,
      pendingConfirmations: newConfirmations,
    };
  };

  const HEADLINES: Record<string, (r: any) => string | null> = {
    getTopProducts: (r) => {
      const rows = r?.top_products;
      if (!Array.isArray(rows)) return null;
      if (rows.length === 0) return `No product sales found for ${r.date_from} to ${r.date_to}.`;
      const top = rows[0];
      return `Top seller (${r.date_from} to ${r.date_to}): **${top.product_name}** with **${Number(top.total_quantity_sold || 0)} sold** (₹${Number(top.total_revenue || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })} revenue).`;
    },
    getBottomProducts: (r) => {
      const rows = r?.bottom_products;
      if (!Array.isArray(rows)) return null;
      if (rows.length === 0) return `No product sales found for ${r.date_from} to ${r.date_to}.`;
      const item = rows[0];
      return `Lowest-performing item (${r.date_from} to ${r.date_to}): **${item.product_name}** with **${Number(item.total_quantity_sold || 0)} sold** (₹${Number(item.total_revenue || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })} revenue).`;
    },
    getSalesSummary: (r) => {
      if (r?.paid_revenue === undefined) return null;
      return `Paid revenue (${r.date_from} to ${r.date_to}) is **₹${Number(r.paid_revenue || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}** across **${r.paid_orders ?? 0} orders** (AOV ₹${Number(r.average_order_value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}).`;
    },
    listLowStockIngredients: (r) => {
      const rows = r?.ingredients;
      if (!Array.isArray(rows)) return null;
      return rows.length === 0
        ? 'All tracked ingredients are currently well stocked.'
        : `Found **${rows.length}** low or out-of-stock ingredient(s). Details are listed below.`;
    },
    getInventorySummary: (r) => {
      if (r?.total_active_products === undefined) return null;
      return `Inventory status: **${r.available_count ?? 0}** available, **${r.low_stock_count ?? 0}** low stock, and **${r.out_of_stock_count ?? 0}** out of stock (${r.total_active_products} active items).`;
    },
    listOrders: (r) => {
      const rows = r?.orders;
      if (!Array.isArray(rows)) return null;
      return `Found **${rows.length}** matching order(s). Details are listed below.`;
    },
  };

  const synthesizeNode = async (
    state: AnalystGraphState,
    config?: LangGraphRunnableConfig
  ): Promise<Partial<AnalystGraphState>> => {
    if (state.pendingConfirmations.length > 0) {
      const msg = 'Please review and confirm the requested operation below.';
      emitCustom(config, { type: 'step', id: 'report', label: 'Preparing your answer', status: 'running' });
      emitCustom(config, { type: 'token', text: msg });
      return { finalAnswer: msg, streamedTokens: true };
    }

    const lastExecuted = state.executedToolCalls[state.executedToolCalls.length - 1];
    const quickHeadline =
      state.executedToolCalls.length === 1 && lastExecuted && lastExecuted.result?.success !== false
        ? HEADLINES[lastExecuted.name]?.(lastExecuted.result)
        : null;
    if (quickHeadline) {
      emitCustom(config, { type: 'step', id: 'report', label: 'Preparing your answer', status: 'running' });
      emitCustom(config, { type: 'token', text: quickHeadline });
      return { finalAnswer: quickHeadline, streamedTokens: true };
    }

    // Avoid sending a dangling model functionCall turn if maxIterations exited mid-loop
    const safeContents = [...state.contents];
    const lastContent = safeContents[safeContents.length - 1];
    if (lastContent?.role === 'model' && lastContent.parts?.some((p: any) => p.functionCall)) {
      safeContents.pop();
    }

    let didStreamTokens = state.streamedTokens;
    const REPORT_SYSTEM_INSTRUCTION =
      'You are Qdine AI Assistant. Summarize verified restaurant tool results concisely in ₹ (INR) where applicable. ' +
      'When tabular, list, or breakdown data is returned (top/bottom products, sales summary, hourly/category/table breakdown, low stock, orders), ' +
      'write ONLY a brief 1-2 sentence key takeaway (for example: top item + count/revenue, or headline total) because the full table/chart is rendered automatically below your message. Do NOT repeat all rows as bullet points.';

    try {
      const synthResult = await fetchGeminiStreamWithRetry(
        ctx.generateUrl,
        {
          contents: [
            ...safeContents,
            {
              role: 'user',
              parts: [{ text: 'Give a brief 1-2 sentence headline summary of the tool results above. Do not repeat full lists or tables.' }],
            },
          ],
          systemInstruction: { parts: [{ text: REPORT_SYSTEM_INSTRUCTION }] },
          generationConfig: {
            maxOutputTokens: Math.min(ctx.maxOutputTokens, 512),
            temperature: 0.2,
            thinkingConfig: { thinkingBudget: 0 },
          },
        },
        (tokenText) => {
          if (!didStreamTokens) {
            emitCustom(config, { type: 'step', id: 'report', label: 'Preparing your answer', status: 'running' });
            didStreamTokens = true;
          }
          emitCustom(config, { type: 'token', text: tokenText });
        },
        ctx.signal,
        1
      );

      const finalText = synthResult.text || 'Completed analysis using verified restaurant data.';
      if (!didStreamTokens) {
        emitCustom(config, { type: 'step', id: 'report', label: 'Preparing your answer', status: 'running' });
        emitCustom(config, { type: 'token', text: finalText });
        didStreamTokens = true;
      }

      return {
        finalAnswer: finalText,
        streamedTokens: didStreamTokens,
        totalInputTokens: state.totalInputTokens + synthResult.promptTokenCount,
        totalOutputTokens: state.totalOutputTokens + synthResult.candidatesTokenCount,
      };
    } catch (err: any) {
      if (err?.name === 'AbortError' || ctx.signal?.aborted) {
        throw err;
      }
      const fallbackText = 'Completed analysis using verified restaurant data.';
      if (!didStreamTokens) {
        emitCustom(config, { type: 'step', id: 'report', label: 'Preparing your answer', status: 'running' });
        emitCustom(config, { type: 'token', text: fallbackText });
      }
      return { finalAnswer: fallbackText, streamedTokens: true };
    }
  };

  const shouldStartWithTools = (state: AnalystGraphState): 'tools' | 'agent' => {
    if (state.pendingToolCalls.length > 0) {
      return 'tools';
    }
    return 'agent';
  };

  const afterTools = (state: AnalystGraphState): 'synthesize' | 'agent' => {
    if (state.pendingConfirmations.length > 0) return 'synthesize';
    const anyFailed = state.executedToolCalls.some((c) => c.result?.success === false);
    return anyFailed ? 'agent' : 'synthesize';
  };

  const shouldContinue = (state: AnalystGraphState): 'tools' | 'synthesize' | typeof END => {
    if (state.pendingToolCalls.length > 0 && state.iterations < maxIterations) {
      return 'tools';
    }
    if (!state.finalAnswer && state.executedToolCalls.length > 0) {
      return 'synthesize';
    }
    return END;
  };

  return new StateGraph(AnalystGraphAnnotation)
    .addNode('agent', agentNode)
    .addNode('tools', toolsNode)
    .addNode('synthesize', synthesizeNode)
    .addConditionalEdges(START, shouldStartWithTools, {
      tools: 'tools',
      agent: 'agent',
    })
    .addConditionalEdges('agent', shouldContinue, {
      tools: 'tools',
      synthesize: 'synthesize',
      [END]: END,
    })
    .addConditionalEdges('tools', afterTools, {
      synthesize: 'synthesize',
      agent: 'agent',
    })
    .addEdge('synthesize', END)
    .compile({ checkpointer: postgresCheckpointer });
}
