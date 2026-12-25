import { ToolLoopAgent, stepCountIs, type ModelMessage } from 'ai';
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
  onFinishUsage?: (usage: {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
  }) => Promise<void> | void;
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
    `When a user asks about sales, trends, top/bottom items, inventory, orders, kitchen timing, finance, or tables, call the relevant tool(s) immediately without preamble text.`,
    `The UI automatically renders interactive charts, KPI cards, and data tables from your tool outputs—keep your written summary concise, structured with clean Markdown, and actionable.`,
    `For mutating actions (creating/updating/deleting products, categories, ingredient stock, recipes, suppliers, restaurant settings, or expenses), call the tool; the user will be prompted to approve or deny it.`,
    `SETTINGS BOUNDARY: You can read and update restaurant branding, profile & contact, menu/bill display, and operating hours via \`getRestaurantSettings\` / \`updateRestaurantSettings\`, but you MUST NEVER modify or access hardware, printer, QZ Tray, print station, or KDS settings—if asked about hardware or printers, tell the user to configure them in Settings → Auto-Print & Hardware.`,
    `IMAGE & DOCUMENT DETECTION: When the user attaches an image, automatically detect what it contains rather than assuming it is always a menu:\n  - Menu / dish price list -> extract all items and call \`createProduct\` (or \`updateProduct\`) in bulk.\n  - Receipt / bill / invoice / expense -> extract category, amount, tax, payment method, date, and description, and call \`createExpense\` (bulk \`items\` if multiple).\n  - Stock sheet / inventory list / supplier card / wastage note -> call \`updateIngredientStock\`, \`createIngredient\`, \`createSupplier\`, or \`recordWastage\` in bulk.\n  - Recipe / prep sheet -> call \`createRecipe\`.\n  - Otherwise, answer the user's question directly using the image and store data.`,
    `BULK RULE: Whenever creating, updating, or deleting MORE THAN ONE entry (such as items extracted from an uploaded photo, multiple products, categories, stock updates, or expenses), you MUST pass all entries in a SINGLE bulk tool call using its \`items\` (or array) parameter so the user receives one Bulk Approval card instead of separate confirmations.`,
    `DISPLAY RULE: Never show raw database IDs/UUIDs to the user in your text or as the main field in tool calls. Always include human-readable names and key details (product \`name\`/\`target_name\`, \`category\`, \`price\`; category \`name\`; ingredient \`name\`, \`unit\`; expense \`category\`, \`amount\`, \`transaction_date\`, \`description\`). Only include \`id\` alongside \`name\` when disambiguating duplicate entries with the exact same name.`,
    `Once a mutating tool returns status 'EXECUTED' or 'FAILED', do NOT call it again for the same entries—briefly confirm the completed result to the user.`,
    `When a tool execution is denied by the user, do not retry it automatically; acknowledge the cancellation.`,
  ].join('\n');
}

/**
 * Gemini requires strict turn alternation:
 * - A model turn with functionCall must immediately follow a user or functionResponse (tool) turn.
 * - Adjacent model turns or orphaned tool-calls cause 400 INVALID_ARGUMENT.
 */
export function normalizeModelMessagesForGemini(messages: ModelMessage[]): ModelMessage[] {
  type AssistantContentArray = Exclude<Extract<ModelMessage, { role: 'assistant' }>['content'], string>;
  type UserContentArray = Exclude<Extract<ModelMessage, { role: 'user' }>['content'], string>;
  type ToolContentArray = Extract<ModelMessage, { role: 'tool' }>['content'];

  const resolvedToolCallIds = new Set<string>();
  const resolvedApprovalIds = new Set<string>();
  for (const msg of messages) {
    if (msg.role === 'tool' && Array.isArray(msg.content)) {
      for (const part of msg.content) {
        if ('toolCallId' in part && part.toolCallId) resolvedToolCallIds.add(part.toolCallId);
        if ('approvalId' in part && part.approvalId) resolvedApprovalIds.add(part.approvalId);
      }
    }
  }

  const normalized: ModelMessage[] = [];

  for (const msg of messages) {
    if (msg.role === 'system') {
      normalized.push(msg);
      continue;
    }

    if (msg.role === 'user') {
      const parts: UserContentArray = Array.isArray(msg.content)
        ? msg.content
        : [{ type: 'text', text: String(msg.content ?? '') }];
      if (parts.length === 0) continue;
      const prev = normalized[normalized.length - 1];
      if (prev && prev.role === 'user' && Array.isArray(prev.content)) {
        prev.content = [...prev.content, ...parts];
      } else {
        normalized.push({ role: 'user', content: parts });
      }
      continue;
    }

    if (msg.role === 'assistant') {
      const rawParts: AssistantContentArray = Array.isArray(msg.content)
        ? msg.content
        : [{ type: 'text', text: String(msg.content ?? '') }];

      const approvedCallIds = new Set<string>();
      for (const part of rawParts) {
        if (part.type === 'tool-approval-request' && resolvedApprovalIds.has(part.approvalId)) {
          approvedCallIds.add(part.toolCallId);
        }
      }

      const filteredParts = rawParts.filter((part) => {
        if (part.type === 'tool-call') {
          return resolvedToolCallIds.has(part.toolCallId) || approvedCallIds.has(part.toolCallId);
        }
        if (part.type === 'tool-approval-request') {
          return resolvedApprovalIds.has(part.approvalId);
        }
        if (part.type === 'text' && !part.text) {
          return false;
        }
        return true;
      });

      if (filteredParts.length === 0) continue;

      const prev = normalized[normalized.length - 1];
      if (prev && prev.role === 'assistant' && Array.isArray(prev.content)) {
        prev.content = [...prev.content, ...filteredParts];
      } else {
        normalized.push({ role: 'assistant', content: filteredParts });
      }
      continue;
    }

    if (msg.role === 'tool') {
      const parts: ToolContentArray = Array.isArray(msg.content) ? msg.content : [];
      if (parts.length === 0) continue;
      const prev = normalized[normalized.length - 1];
      if (prev && prev.role === 'tool' && Array.isArray(prev.content)) {
        prev.content = [...prev.content, ...parts];
      } else if (prev && prev.role === 'assistant') {
        normalized.push({ role: 'tool', content: parts });
      }
    }
  }

  return normalized;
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
    stopWhen: stepCountIs(8),
    prepareStep: ({ messages }) => ({
      messages: normalizeModelMessagesForGemini(messages),
    }),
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
