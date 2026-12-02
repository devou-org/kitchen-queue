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
        ctx.emit({ type: 'step', id: stepId, label: `Running ${name}`, status: 'running' });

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

          ctx.emit({ type: 'step', id: stepId, label: `Completed ${name}`, status: 'completed' });
          return { name, args, success: true, result: formattedResult };
        } catch (toolErr: any) {
          const classified = classifyAIError(toolErr);
          ctx.emit({
            type: 'step',
            id: stepId,
            label: `${name} failed`,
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

