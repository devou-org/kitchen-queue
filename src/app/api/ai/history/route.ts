import { NextRequest, NextResponse } from 'next/server';
import { AIAccessControlService } from '@/modules/ai/security/ai-access-control.service';
import { AIChatHistoryRepository } from '@/modules/ai/ai-chat-history.repository';
import { withObservability } from '@/lib/observability';

export const dynamic = 'force-dynamic';

async function _GET(request: NextRequest) {
  try {
    const auth = await AIAccessControlService.resolveRequestAuth(request);
    if (auth.errorResponse || !auth.restaurantId) {
      return (
        auth.errorResponse ||
        NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 })
      );
    }

    const { searchParams } = new URL(request.url);
    const requestedSessionId = searchParams.get('sessionId');
    const search = searchParams.get('search') || '';

    const conversations = await AIChatHistoryRepository.listConversations(
      auth.restaurantId,
      search
    );

    const activeSessionId =
      requestedSessionId || (conversations.length > 0 ? conversations[0].id : null);

    const messages = activeSessionId
      ? await AIChatHistoryRepository.getMessagesByRestaurant(auth.restaurantId, activeSessionId)
      : [];

    return NextResponse.json({
      success: true,
      conversations,
      activeSessionId,
      messages,
    });
  } catch (err) {
    console.error('GET /api/ai/history error:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to load chat history' },
      { status: 500 }
    );
  }
}

async function _DELETE(request: NextRequest) {
  try {
    const auth = await AIAccessControlService.resolveRequestAuth(request);
    if (auth.errorResponse || !auth.restaurantId) {
      return (
        auth.errorResponse ||
        NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 })
      );
    }

    const { searchParams } = new URL(request.url);
    const sessionId = searchParams.get('sessionId') || undefined;

    await AIChatHistoryRepository.clearMessagesByRestaurant(auth.restaurantId, sessionId);
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('DELETE /api/ai/history error:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to clear chat history' },
      { status: 500 }
    );
  }
}

export const GET = withObservability('/api/ai/history', _GET);
export const DELETE = withObservability('/api/ai/history', _DELETE);
