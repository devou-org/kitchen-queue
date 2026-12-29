import { NextRequest, NextResponse } from 'next/server';
import {
  createAgentUIStream,
  createUIMessageStream,
  createUIMessageStreamResponse,
  isToolUIPart,
  type UIMessage,
} from 'ai';
import { AIAccessControlService } from '@/modules/ai/security/ai-access-control.service';
import { AIRepository } from '@/modules/ai/ai.repository';
import { AIChatHistoryRepository } from '@/modules/ai/ai-chat-history.repository';
import { getRestaurantContext } from '@/modules/ai/services/restaurant-context.service';
import { createAnalystAgent } from '@/modules/ai/agent';
import { routeQueryDomains } from '@/modules/ai/domain-router';
import { classifyAIError } from '@/modules/ai/errors/ai-error-handler';
import { withObservability } from '@/lib/observability';

export const dynamic = 'force-dynamic';

const ANALYST_REQUEST_TYPE = 'BUSINESS_ANALYST_CHAT';

/**
 * Strips incomplete/aborted tool parts from historical assistant UIMessages
 * so multi-turn conversations never send dangling tool calls to Gemini.
 */
function sanitizeIncomingUIMessages(rawMessages: UIMessage[]): UIMessage[] {
  const lastUserIdx = rawMessages.reduce(
    (last, m, i) => (m?.role === 'user' ? i : last),
    -1
  );

  return rawMessages
    .map((msg, idx) => {
      if (!msg || !Array.isArray(msg.parts)) return msg;
      if (msg.role !== 'assistant') return msg;

      const filteredParts = msg.parts.filter((part) => {
        if (!isToolUIPart(part)) return true;
        const state = part.state;
        if (
          state === 'output-available' ||
          state === 'output-error' ||
          state === 'output-denied' ||
          state === 'approval-responded'
        ) {
          return true;
        }
        // Keep active approval-requested only if it belongs to the latest turn
        if (state === 'approval-requested' && idx > lastUserIdx) {
          return true;
        }
        return false;
      });

      return { ...msg, parts: filteredParts };
    })
    .filter((msg) => msg && (!Array.isArray(msg.parts) || msg.parts.length > 0));
}

async function _POST(request: NextRequest) {
  const startTime = Date.now();
  try {
    const [auth, globalConfig] = await Promise.all([
      AIAccessControlService.resolveRequestAuth(request),
      AIRepository.getGlobalConfig(),
    ]);
    if (auth.errorResponse || !auth.restaurantId) {
      return (
        auth.errorResponse ||
        NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 })
      );
    }

    const creditData = await AIRepository.getRestaurantAICredits(auth.restaurantId, {
      globalConfig,
      restaurant: auth.restaurant,
    });
    if (
      creditData.remaining_credits <= 0 ||
      creditData.used_credits >= creditData.allocated_credits
    ) {
      return NextResponse.json(
        {
          success: false,
          creditsExhausted: true,
          error:
            'Credits used fully. If you want more, buy credits from admin. Credits reset every month.',
        },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const rawMessages = Array.isArray(body?.messages) ? body.messages : [];
    const sessionId =
      typeof body?.sessionId === 'string' && body.sessionId.trim()
        ? body.sessionId.trim()
        : 'default';
    const messages = sanitizeIncomingUIMessages(rawMessages);
    if (messages.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Messages array is required' },
        { status: 400 }
      );
    }

    const restaurantId = auth.restaurantId;
    const latestIncoming = messages[messages.length - 1];
    if (latestIncoming) {
      AIChatHistoryRepository.upsertMessage(restaurantId, latestIncoming, sessionId).catch((err) =>
        console.error('Failed to persist incoming AI chat message:', err)
      );
    }

    const stream = createUIMessageStream({
      originalMessages: messages,
      execute: async ({ writer }) => {
        writer.write({
          type: 'data-status',
          id: 'route-status',
          data: {
            label: 'Choosing tools',
            status: 'running',
            rightText: 'Routing',
          },
        });

        const [profile, context, routeResult] = await Promise.all([
          AIAccessControlService.getAccessProfile({
            restaurantId,
            isAdmin: Boolean(auth.isAdmin),
            permissions: auth.permissions,
            restaurant: auth.restaurant,
          }),
          getRestaurantContext(restaurantId, auth.restaurant),
          routeQueryDomains(messages),
        ]);

        writer.write({
          type: 'data-status',
          id: 'route-status',
          data: {
            label: 'Choosing tools',
            status: 'done',
            rightText: 'Ready',
          },
        });

        const { agent, modelId } = createAnalystAgent({
          restaurantId,
          userId: auth.userId,
          restaurantName: context.rest.name || 'Restaurant',
          businessDate: context.currentBusinessDate,
          currency: context.rest.currency || 'INR',
          timezone: context.rest.timezone || 'Asia/Kolkata',
          profile,
          overrideModel: globalConfig.model,
          activeDomains: routeResult.domains,
          hasImage: routeResult.hasImage,
          onFinishUsage: async ({ inputTokens, cachedInputTokens, outputTokens, totalTokens }) => {
            try {
              await AIRepository.logRequestUsage({
                restaurantId,
                requestType: ANALYST_REQUEST_TYPE,
                model: modelId,
                inputTokens: inputTokens + routeResult.usage.inputTokens,
                cachedInputTokens: cachedInputTokens + routeResult.usage.cachedInputTokens,
                outputTokens: outputTokens + routeResult.usage.outputTokens,
                totalTokens: totalTokens + routeResult.usage.totalTokens,
                status: 'SUCCESS',
                responseTimeMs: Date.now() - startTime,
              });
            } catch (logErr) {
              console.error('Failed to log AI usage:', logErr);
            }
          },
        });

        const agentStream = await createAgentUIStream({
          agent,
          uiMessages: messages,
          abortSignal: request.signal,
          sendStart: false,
        });
        writer.merge(agentStream);
      },
      onEnd: async ({ responseMessage }) => {
        if (responseMessage) {
          try {
            await AIChatHistoryRepository.upsertMessage(restaurantId, responseMessage, sessionId);
          } catch (persistErr) {
            console.error('Failed to persist assistant AI chat message:', persistErr);
          }
        }
      },
      onError: (err) => {
        const classified = classifyAIError(err);
        console.error('API /api/ai/chat stream error:', err);
        return classified.userMessage;
      },
    });

    return createUIMessageStreamResponse({ stream });
  } catch (err: unknown) {
    const classified = classifyAIError(err);
    console.error('API /api/ai/chat POST error:', err);
    return NextResponse.json(
      { success: false, code: classified.code, error: classified.userMessage },
      { status: classified.statusCode }
    );
  }
}

export const POST = withObservability('/api/ai/chat', _POST);
