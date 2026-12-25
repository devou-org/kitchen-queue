import { ToolLoopAgent, stepCountIs } from 'ai';
import { getAIModel } from './model';
import { buildAuthorizedAnalystTools } from './tools/analyst-tools';
import type { RestaurantAccessProfile } from './security/ai-access-control.service';

export interface CreateAnalystAgentParams {
  restaurantId: string;
  userId?: string;
  restaurantName: string;
  businessDate: string;
  currency?: string;
  timezone?: string;
  profile: RestaurantAccessProfile;
  overrideModel?: string;
  onFinishUsage?: (usage: { inputTokens: number; outputTokens: number; totalTokens: number }) => Promise<void> | void;
}

export function buildAnalystInstructions(params: {
  restaurantName: string;
  businessDate: string;
  currency?: string;
  timezone?: string;
}): string {
  const { restaurantName, businessDate, currency = 'INR', timezone = 'Asia/Kolkata' } = params;
  return [
    `You are Qdine AI Business Analyst for "${restaurantName}".`,
    `Today's business date is ${businessDate} (${timezone}). Currency: ${currency}.`,
    `Use the available tools to answer questions accurately with real restaurant data. Never invent numbers.`,
    `When a user asks about sales, trends, top/bottom items, inventory, orders, kitchen timing, finance, or tables, call the relevant tool(s) first.`,
    `The UI automatically renders interactive charts, KPI cards, and data tables from your tool outputs—keep your written summary concise, actionable, and easy to scan.`,
    `For mutating actions (creating/updating/deleting products, categories, ingredient stock, or expenses), call the tool; the user will be prompted to approve or deny it.`,
    `When a tool execution is denied by the user, do not retry it automatically; acknowledge the cancellation.`,
  ].join('\n');
}

export function createAnalystAgent(params: CreateAnalystAgentParams) {
  const { model, modelId } = getAIModel(params.overrideModel);
  const { tools, toolApproval } = buildAuthorizedAnalystTools({
    restaurantId: params.restaurantId,
    userId: params.userId,
    profile: params.profile,
  });

  const agent = new ToolLoopAgent({
    model,
    instructions: buildAnalystInstructions({
      restaurantName: params.restaurantName,
      businessDate: params.businessDate,
      currency: params.currency,
      timezone: params.timezone,
    }),
    tools,
    toolApproval,
    stopWhen: stepCountIs(4),
    onFinish: async ({ totalUsage }) => {
      if (params.onFinishUsage) {
        const inputTokens = totalUsage?.inputTokens ?? 0;
        const outputTokens = totalUsage?.outputTokens ?? 0;
        const totalTokens = totalUsage?.totalTokens ?? inputTokens + outputTokens;
        await params.onFinishUsage({ inputTokens, outputTokens, totalTokens });
      }
    },
  });

  return { agent, modelId };
}

