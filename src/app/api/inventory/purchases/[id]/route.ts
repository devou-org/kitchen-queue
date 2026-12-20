import { NextRequest, NextResponse } from 'next/server';
import { resolveRestaurantId } from '../../helper';
import { deletePurchaseOrder } from '@/lib/inventory';
import { withObservability } from '@/lib/observability';

async function _DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const restaurantId = await resolveRestaurantId(request);
    if (!restaurantId) {
      return NextResponse.json({ success: false, error: 'Unauthorized or restaurant not found' }, { status: 401 });
    }

    const { id } = await params;
    await deletePurchaseOrder(restaurantId, id);
    return NextResponse.json({ success: true, message: 'Purchase order deleted' });
  } catch (error: any) {
    console.error('Delete purchase order error:', error);
    const status = error.message === 'Purchase order not found' ? 404 : 500;
    return NextResponse.json({ success: false, error: error.message }, { status });
  }
}

export const DELETE = withObservability('/api/inventory/purchases/[id]', _DELETE);
