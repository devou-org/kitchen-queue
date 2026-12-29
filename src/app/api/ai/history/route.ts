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

    const messages = await AIChatHistoryRepository.getMessagesByRestaurant(auth.restaurantId);
    return NextResponse.json({ success: true, messages });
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

    await AIChatHistoryRepository.clearMessagesByRestaurant(auth.restaurantId);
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

