import { NextRequest, NextResponse } from 'next/server';
import { createAgentUIStreamResponse } from 'ai';
import { AIAccessControlService } from '@/modules/ai/security/ai-access-control.service';
import { AIRepository } from '@/modules/ai/ai.repository';
import { getRestaurantContext } from '@/modules/ai/services/restaurant-context.service';
import { createAnalystAgent } from '@/modules/ai/agent';
import { classifyAIError } from '@/modules/ai/errors/ai-error-handler';
import { withObservability } from '@/lib/observability';

export const dynamic = 'force-dynamic';

const ANALYST_REQUEST_TYPE = 'BUSINESS_ANALYST_CHAT';

async function _POST(request: NextRequest) {
  const startTime = Date.now();
  try {
    const auth = await AIAccessControlService.resolveRequestAuth(request);
    if (auth.errorResponse || !auth.restaurantId) {
      return (
        auth.errorResponse ||
        NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 })
      );
    }

    const creditData = await AIRepository.getRestaurantAICredits(auth.restaurantId);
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
    const messages = Array.isArray(body?.messages) ? body.messages : [];
    if (messages.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Messages array is required' },
        { status: 400 }
      );
    }

    const [profile, context, globalConfig] = await Promise.all([
      AIAccessControlService.getAccessProfile({
        restaurantId: auth.restaurantId,
        isAdmin: Boolean(auth.isAdmin),
        permissions: auth.permissions,
      }),
      getRestaurantContext(auth.restaurantId),
      AIRepository.getGlobalConfig(),
    ]);

    const { agent, modelId } = createAnalystAgent({
      restaurantId: auth.restaurantId,
      userId: auth.userId,
      restaurantName: context.rest.name || 'Restaurant',
      businessDate: context.currentBusinessDate,
      currency: context.rest.currency || 'INR',
      timezone: context.rest.timezone || 'Asia/Kolkata',
      profile,
      overrideModel: globalConfig.model,
      onFinishUsage: async ({ inputTokens, outputTokens, totalTokens }) => {
        try {
          await AIRepository.logRequestUsage({
            restaurantId: auth.restaurantId,
            requestType: ANALYST_REQUEST_TYPE,
            model: modelId,
            inputTokens,
            outputTokens,
            totalTokens,
            status: 'SUCCESS',
            responseTimeMs: Date.now() - startTime,
          });
        } catch (logErr) {
          console.error('Failed to log AI usage:', logErr);
        }
      },
    });

    return await createAgentUIStreamResponse({
      agent,
      uiMessages: messages,
      abortSignal: request.signal,
    });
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
