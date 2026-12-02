import { NextRequest, NextResponse } from 'next/server';
import { AIAnalystService } from '@/modules/ai/ai-analyst.service';
import { AIRepository } from '@/modules/ai/ai.repository';
import { AIAccessControlService } from '@/modules/ai/security/ai-access-control.service';
import { classifyAIError } from '@/modules/ai/errors/ai-error-handler';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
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
            },
            (event) => sendEvent(event)
          );
        } catch (err: unknown) {
          const classified = classifyAIError(err);
          sendEvent({ type: 'error', code: classified.code, message: classified.userMessage });
        } finally {
          try {
            controller.close();
          } catch {}
        }
      },
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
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

