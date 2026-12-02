import { Annotation, END, START, StateGraph } from '@langchain/langgraph';
import type { GeminiContent } from '../ai.service';
import type { AIModuleRegistry } from '../registry/ai-module.registry';
import type { RestaurantAccessProfile } from '../security/ai-access-control.service';
import { classifyAIError } from '../errors/ai-error-handler';
import type { AIStreamEvent } from '../ai-analyst.service';

export interface ExecutedToolCall {
  name: string;
  args: any;
  result: any;
}

export interface PendingToolCall {
  name: string;
  args: Record<string, any>;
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
  pendingConfirmations: Annotation<any[]>({
    reducer: (_, next) => next,
    default: () => [],
  }),
  finalAnswer: Annotation<string>({
    reducer: (_, next) => next,
    default: () => '',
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
  maxOutputTokens: number;
  dynamicTools: any[];
  dynamicSystemInstruction: string;
  systemInstructionBase: string;
  maxIterations?: number;
  registry: AIModuleRegistry;
  emit: (event: AIStreamEvent) => void;
}

async function fetchGeminiWithRetry(url: string, body: any, maxRetries = 3): Promise<any> {
  let response: Response | null = null;
  let retries = 0;

  while (retries <= maxRetries) {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (response.ok) break;
    if ((response.status === 503 || response.status === 429) && retries < maxRetries) {
      retries++;
      await new Promise((r) => setTimeout(r, 1000 * retries));
    } else {
      break;
    }
  }

  if (!response || !response.ok) {
    const errText = response ? await response.text() : 'No response';
    throw new Error(`Gemini API returned status ${response?.status}: ${errText}`);
  }

  return response.json();
}

/**
 * Builds and compiles a LangGraph.js StateGraph for the Qdine AI Analyst
 * multi-turn Gemini tool-calling, deduplication, and synthesis workflow.
 */
export function createAnalystGraph(ctx: AnalystGraphContext) {
  const maxIterations = ctx.maxIterations ?? 5;

  const agentNode = async (state: AnalystGraphState): Promise<Partial<AnalystGraphState>> => {
    const nextIteration = state.iterations + 1;

    const resJson = await fetchGeminiWithRetry(ctx.generateUrl, {
      contents: state.contents,
      systemInstruction: { parts: [{ text: ctx.dynamicSystemInstruction }] },
      tools: ctx.dynamicTools,
      generationConfig: { maxOutputTokens: ctx.maxOutputTokens, temperature: 0.2 },
    });

    const usage = resJson.usageMetadata || {};
    const totalInputTokens = state.totalInputTokens + (usage.promptTokenCount || 0);
    const totalOutputTokens = state.totalOutputTokens + (usage.candidatesTokenCount || 0);

    const candidate = resJson.candidates?.[0];
    const parts = candidate?.content?.parts || [];
    const functionCallParts = parts.filter((p: any) => p.functionCall);

    if (functionCallParts.length > 0) {
      const seenSet = new Set(state.seenToolSignatures);
      const freshCalls: PendingToolCall[] = [];

      for (const part of functionCallParts) {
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
          totalInputTokens,
          totalOutputTokens,
        };
      }

      return {
        iterations: nextIteration,
        contents: [...state.contents, candidate.content],
        pendingToolCalls: freshCalls,
        totalInputTokens,
        totalOutputTokens,
      };
    }

    const finalAnswer = parts.map((p: any) => p.text || '').join('');
    return {
      iterations: nextIteration,
      finalAnswer,
      pendingToolCalls: [],
      totalInputTokens,
      totalOutputTokens,
    };
  };

  const toolsNode = async (state: AnalystGraphState): Promise<Partial<AnalystGraphState>> => {
    const newSignatures = [...state.seenToolSignatures];
    const newConfirmations = [...state.pendingConfirmations];

    const toolResults = await Promise.all(
      state.pendingToolCalls.map(async (call, idx) => {
        const { name, args } = call;
        newSignatures.push(`${name}::${JSON.stringify(args || {})}`);
        const stepId = `tool-${state.iterations}-${idx}-${name}`;
        ctx.emit({ type: 'step', id: stepId, label: getFriendlyToolLabel(name, 'running'), status: 'running' });

        try {
          const timeoutPromise = new Promise((_, reject) =>
            setTimeout(() => reject(new Error(`Tool ${name} execution timed out`)), 4500)
          );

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
            ctx.emit({ type: 'confirmation', data: formattedResult });
          }

          ctx.emit({ type: 'step', id: stepId, label: getFriendlyToolLabel(name, 'completed'), status: 'completed' });
          return { name, args, success: true, result: formattedResult };
        } catch (toolErr: any) {
          const classified = classifyAIError(toolErr);
          ctx.emit({
            type: 'step',
            id: stepId,
            label: getFriendlyToolLabel(name, 'failed'),
            status: 'error',
            detail: classified.userMessage,
          });
          return {
            name,
            args,
            success: false,
            result: { success: false, code: classified.code, error: classified.userMessage },
          };
        }
      })
    );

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

    return {
      contents: [...state.contents, functionResponseMessage],
      pendingToolCalls: [],
      executedToolCalls: updatedExecuted,
      seenToolSignatures: newSignatures,
      pendingConfirmations: newConfirmations,
    };
  };

  const synthesizeNode = async (state: AnalystGraphState): Promise<Partial<AnalystGraphState>> => {
    if (state.pendingConfirmations.length > 0) {
      return { finalAnswer: 'Please review and confirm the requested operation below.' };
    }

    let synthesized = '';
    try {
      const synthJson = await fetchGeminiWithRetry(
        ctx.generateUrl,
        {
          contents: [
            ...state.contents,
            {
              role: 'user',
              parts: [{ text: 'Provide a concise, direct summary of the tool results above to answer the user.' }],
            },
          ],
          systemInstruction: { parts: [{ text: ctx.systemInstructionBase }] },
          generationConfig: { maxOutputTokens: ctx.maxOutputTokens, temperature: 0.2 },
        },
        1
      );
      const usage = synthJson.usageMetadata || {};
      const textParts = synthJson.candidates?.[0]?.content?.parts
        ?.map((p: any) => p.text || '')
        .join('');
      if (textParts) synthesized = textParts;

      return {
        finalAnswer: synthesized || 'Completed analysis using verified restaurant data.',
        totalInputTokens: state.totalInputTokens + (usage.promptTokenCount || 0),
        totalOutputTokens: state.totalOutputTokens + (usage.candidatesTokenCount || 0),
      };
    } catch {
      return { finalAnswer: 'Completed analysis using verified restaurant data.' };
    }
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
    .addEdge(START, 'agent')
    .addConditionalEdges('agent', shouldContinue, {
      tools: 'tools',
      synthesize: 'synthesize',
      [END]: END,
    })
    .addEdge('tools', 'agent')
    .addEdge('synthesize', END)
    .compile();
}

