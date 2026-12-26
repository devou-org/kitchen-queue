import { ToolLoopAgent, stepCountIs, type ModelMessage } from 'ai';
import { logger } from '@/lib/logger';
import { getAIModel } from './model';
import { buildAuthorizedAnalystTools } from './tools/analyst-tools';
import { getActiveToolNamesForDomains, type AIDomain } from './domain-router';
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
  activeDomains?: AIDomain[];
  hasImage?: boolean;
  onFinishUsage?: (usage: {
    inputTokens: number;
    cachedInputTokens: number;
    outputTokens: number;
    totalTokens: number;
  }) => Promise<void> | void;
}

export function buildAnalystInstructions(params: {
  restaurantName: string;
  businessDate: string;
  currency?: string;
  timezone?: string;
  activeDomains?: AIDomain[];
  hasImage?: boolean;
}): string {
  const {
    restaurantName,
    businessDate,
    currency = 'INR',
    timezone = 'Asia/Kolkata',
    activeDomains,
    hasImage = false,
  } = params;
  const includeSettings = !activeDomains || activeDomains.includes('settings');

  const lines = [
    `You are Qdine AI Business Analyst.`,
    `Use the available tools to answer questions accurately with real restaurant data. Never invent numbers or guess today's date.`,
    `ACCESS & TOOL AVAILABILITY: If no tool is available for the requested data or action, or if the user's permissions/plan do not allow it, clearly reply: "I'm not able to access or perform that with your current permissions or available tools." Never guess or fabricate a response.`,
    `When a user asks about sales, trends, top/bottom items, inventory, orders, kitchen timing, finance, or tables, call the relevant tool(s) immediately without preamble text.`,
    `The UI automatically renders interactive charts, KPI cards, and data tables from your tool outputs—keep your written summary concise, structured with clean Markdown, and actionable.`,
    `When a tool reports no data or no sales for a date range, tell the user clearly and do NOT retry with different dates unless the user asks for another period.`,
    `For mutating actions (creating/updating/deleting products, categories, ingredient stock, recipes, suppliers, restaurant settings, or expenses), call the tool; the user will be prompted to approve or deny it.`,
    `BULK RULE: Whenever creating, updating, or deleting MORE THAN ONE entry (such as items extracted from an uploaded photo, multiple products, categories, stock updates, or expenses), you MUST pass all entries in a SINGLE bulk tool call using its \`items\` (or array) parameter so the user receives one Bulk Approval card instead of separate confirmations.`,
    `DISPLAY RULE: Never show raw database IDs/UUIDs to the user in your text or as the main field in tool calls. Always include human-readable names and key details (product \`name\`/\`target_name\`, \`category\`, \`price\`; category \`name\`; ingredient \`name\`, \`unit\`; expense \`category\`, \`amount\`, \`transaction_date\`, \`description\`). Only include \`id\` alongside \`name\` when disambiguating duplicate entries with the exact same name.`,
    `Once a mutating tool returns status 'EXECUTED' or 'FAILED', do NOT call it again for the same entries—briefly confirm the completed result to the user.`,
    `When a tool execution is denied by the user, do not retry it automatically; acknowledge the cancellation.`,
  ];

  if (includeSettings) {
    lines.push(
      `SETTINGS BOUNDARY: You can read and update restaurant branding, profile & contact, menu/bill display, and operating hours via \`getRestaurantSettings\` / \`updateRestaurantSettings\`, but you MUST NEVER modify or access hardware, printer, QZ Tray, print station, or KDS settings—if asked about hardware or printers, tell the user to configure them in Settings → Auto-Print & Hardware.`
    );
  }

  if (hasImage) {
    lines.push(
      `IMAGE & DOCUMENT DETECTION: When the user attaches an image, automatically detect what it contains rather than assuming it is always a menu:\n  - Menu / dish price list -> extract all items and call \`createProduct\` (or \`updateProduct\`) in bulk.\n  - Receipt / bill / invoice / expense -> extract category, amount, tax, payment method, date, and description, and call \`createExpense\` (bulk \`items\` if multiple).\n  - Stock sheet / inventory list / supplier card / wastage note -> call \`updateIngredientStock\`, \`createIngredient\`, \`createSupplier\`, or \`recordWastage\` in bulk.\n  - Recipe / prep sheet -> call \`createRecipe\`.\n  - Otherwise, answer the user's question directly using the image and store data.`
    );
  }

  lines.push(
    `Current context — Restaurant: "${restaurantName}". Today's business date: ${businessDate} (${timezone}). Currency: ${currency}.`
  );

  return lines.join('\n');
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

  // Keep only the last 6 user turns to bound multi-turn token growth
  const userIndices: number[] = [];
  for (let i = 0; i < normalized.length; i++) {
    if (normalized[i].role === 'user') userIndices.push(i);
  }
  const latestUserIdx = userIndices.length > 0 ? userIndices[userIndices.length - 1] : -1;
  const windowStartIdx =
    userIndices.length > 6 ? userIndices[userIndices.length - 6] : 0;

  const trimmed = normalized
    .filter((msg, idx) => msg.role === 'system' || idx >= windowStartIdx)
    .map((msg, idx, arr) => {
      const currentLatestUserIdx = arr.reduce(
        (last, m, i) => (m.role === 'user' ? i : last),
        -1
      );
      const isOlderTurn = currentLatestUserIdx !== -1 && idx < currentLatestUserIdx;

      // Strip attached images/files from older user turns
      if (msg.role === 'user' && isOlderTurn && Array.isArray(msg.content)) {
        const cleaned = msg.content.filter((part) => part.type !== 'file' && part.type !== 'image');
        const nextContent: UserContentArray =
          cleaned.length > 0 ? cleaned : [{ type: 'text', text: '[Image attachment omitted]' }];
        return { ...msg, content: nextContent };
      }

      // Compact bulky tool outputs from older turns to a 1-line summary
      if (msg.role === 'tool' && isOlderTurn && Array.isArray(msg.content)) {
        const compacted: ToolContentArray = msg.content.map((part) => {
          if (part.type === 'tool-result') {
            return {
              ...part,
              output: { type: 'text', value: `[Previous ${part.toolName} result omitted]` },
            };
          }
          return part;
        });
        return { ...msg, content: compacted };
      }

      return msg;
    });

  void latestUserIdx;
  return trimmed;
}

export function createAnalystAgent(params: CreateAnalystAgentParams) {
  const { model, modelId } = getAIModel(params.overrideModel);
  const { tools, toolApproval } = buildAuthorizedAnalystTools({
    restaurantId: params.restaurantId,
    userId: params.userId,
    profile: params.profile,
  });

  const allToolNames = Object.keys(tools);
  const routedToolNames = params.activeDomains?.length
    ? getActiveToolNamesForDomains(params.activeDomains, allToolNames)
    : allToolNames;
  const activeToolsByStep = new Map<number, string[]>();

  const agent = new ToolLoopAgent({
    model,
    instructions: buildAnalystInstructions({
      restaurantName: params.restaurantName,
      businessDate: params.businessDate,
      currency: params.currency,
      timezone: params.timezone,
      activeDomains: params.activeDomains,
      hasImage: params.hasImage,
    }),
    tools,
    toolApproval,
    stopWhen: stepCountIs(8),
    prepareStep: ({ messages, stepNumber }) => {
      activeToolsByStep.set(stepNumber, routedToolNames);
      return {
        messages: normalizeModelMessagesForGemini(messages),
        activeTools: routedToolNames as Array<keyof typeof tools>,
      };
    },
    onStepFinish: (step) => {
      const inputTokens = step.usage?.inputTokens ?? 0;
      const meta = step.providerMetadata?.google as
        | { usageMetadata?: { cachedContentTokenCount?: number } }
        | undefined;
      const cachedInputTokens =
        step.usage?.inputTokenDetails?.cacheReadTokens ??
        Number(meta?.usageMetadata?.cachedContentTokenCount ?? 0);
      const uncachedInputTokens = Math.max(0, inputTokens - cachedInputTokens);
      const outputTokens = step.usage?.outputTokens ?? 0;

      const sentToolNames = activeToolsByStep.get(step.stepNumber) ?? allToolNames;
      const resultByCallId = new Map<
        string,
        { chars: number; bytes: number; preview: string }
      >();
      for (const tr of step.toolResults ?? []) {
        const raw = 'output' in tr ? tr.output : undefined;
        let serialized = '';
        try {
          serialized = raw === undefined ? '' : JSON.stringify(raw);
        } catch {
          serialized = String(raw);
        }
        resultByCallId.set(tr.toolCallId, {
          chars: serialized.length,
          bytes: Buffer.byteLength(serialized, 'utf8'),
          preview: serialized.length > 500 ? `${serialized.slice(0, 500)}…` : serialized,
        });
      }

      const toolsCalled = (step.toolCalls ?? []).map((tc) => {
        const resInfo = resultByCallId.get(tc.toolCallId);
        return {
          toolName: tc.toolName,
          args: tc.input,
          resultChars: resInfo?.chars ?? 0,
          resultBytes: resInfo?.bytes ?? 0,
          resultPreview: resInfo?.preview ?? '',
        };
      });

      logger.info('ai step', {
        restaurantId: params.restaurantId,
        model: modelId,
        stepNumber: step.stepNumber,
        inputTokens,
        cachedInputTokens,
        uncachedInputTokens,
        outputTokens,
        toolsSentCount: sentToolNames.length,
        toolsSentNames: sentToolNames,
        toolsCalled,
      });
    },
    onFinish: async ({ totalUsage, steps }) => {
      if (params.onFinishUsage) {
        const inputTokens = totalUsage?.inputTokens ?? 0;
        const outputTokens = totalUsage?.outputTokens ?? 0;
        const totalTokens = totalUsage?.totalTokens ?? inputTokens + outputTokens;
        const cachedFromSteps = Array.isArray(steps)
          ? steps.reduce((sum, s) => {
              const meta = s.providerMetadata?.google as
                | { usageMetadata?: { cachedContentTokenCount?: number } }
                | undefined;
              return sum + Number(meta?.usageMetadata?.cachedContentTokenCount ?? 0);
            }, 0)
          : 0;
        const cachedInputTokens =
          totalUsage?.inputTokenDetails?.cacheReadTokens ?? cachedFromSteps;
        await params.onFinishUsage({ inputTokens, cachedInputTokens, outputTokens, totalTokens });
      }
    },
  });

  return { agent, modelId };
}
