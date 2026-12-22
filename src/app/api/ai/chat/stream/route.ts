import { NextRequest, NextResponse } from 'next/server';
import { AIAnalystService } from '@/modules/ai/ai-analyst.service';
import { AIRepository } from '@/modules/ai/ai.repository';
import { AIAccessControlService } from '@/modules/ai/security/ai-access-control.service';
import { classifyAIError } from '@/modules/ai/errors/ai-error-handler';
import { withObservability } from '@/lib/observability';

export const dynamic = 'force-dynamic';

async function _POST(request: NextRequest) {
  try {
    const auth = await AIAccessControlService.resolveRequestAuth(request);
    if (auth.errorResponse || !auth.restaurantId) {
      return auth.errorResponse || NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const creditData = await AIRepository.getRestaurantAICredits(auth.restaurantId);
    if (creditData.remaining_credits <= 0 || creditData.used_credits >= creditData.allocated_credits) {
      return NextResponse.json(
        {
          success: false,
          creditsExhausted: true,
          error: 'Credits used fully. If you want more, buy credits from admin. Credits reset every month.',
        },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const { message, sessionId } = body;

    if (!message || typeof message !== 'string' || !message.trim()) {
      return NextResponse.json({ success: false, error: 'Message is required' }, { status: 400 });
    }

    const encoder = new TextEncoder();
    const abortController = new AbortController();
    const onReqAbort = () => abortController.abort();
    request.signal.addEventListener('abort', onReqAbort, { once: true });

    const stream = new ReadableStream({
      async start(controller) {
        const sendEvent = (data: unknown) => {
          try {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
          } catch {
            // Stream closed by client
          }
        };

        try {
          await AIAnalystService.processChatStream(
            {
              restaurantId: auth.restaurantId!,
              userId: auth.userId,
              isAdmin: auth.isAdmin,
              permissions: auth.permissions,
              sessionId,
              message: message.trim(),
              signal: abortController.signal,
            },
            (event) => sendEvent(event)
          );
        } catch (err: unknown) {
          if ((err as any)?.name !== 'AbortError' && !abortController.signal.aborted) {
            const classified = classifyAIError(err);
            sendEvent({ type: 'error', code: classified.code, message: classified.userMessage });
          }
        } finally {
          request.signal.removeEventListener('abort', onReqAbort);
          try {
            controller.close();
          } catch {}
        }
      },
      cancel() {
        abortController.abort();
      },
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'X-Accel-Buffering': 'no',
        Connection: 'keep-alive',
      },
    });
  } catch (err: unknown) {
    const classified = classifyAIError(err);
    return NextResponse.json(
      { success: false, code: classified.code, error: classified.userMessage },
      { status: classified.statusCode }
    );
  }
}

export const POST = withObservability('/api/ai/chat/stream', _POST);
