import { NextRequest, NextResponse } from 'next/server';
import { updateProductSequence, getRestaurantBySlug } from '@/lib/db';
import { requireAdmin } from '@/lib/auth';
import { withObservability } from '@/lib/observability';

async function _POST(request: NextRequest) {
  try {
    const admin = await requireAdmin(request);
    if (!admin) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const slug = request.headers.get('x-restaurant-slug');
    let restaurantId = admin.restaurantId || (admin as any).restaurant_id;

    if (slug && !restaurantId) {
      const restaurant = await getRestaurantBySlug(slug);
      if (restaurant) restaurantId = restaurant.id;
    }

    if (!restaurantId) {
      return NextResponse.json({ success: false, error: 'Restaurant context required' }, { status: 400 });
    }

    const body = await request.json().catch(() => ({}));
    const { orderedProductIds } = body;

    if (!Array.isArray(orderedProductIds) || orderedProductIds.length === 0) {
      return NextResponse.json(
        { success: false, error: 'orderedProductIds array is required' },
        { status: 400 }
      );
    }

    const result = await updateProductSequence(restaurantId, orderedProductIds);
    if (!result.success) {
      return NextResponse.json(
        { success: false, error: result.error || 'Failed to update menu item order' },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, data: result.products });
  } catch (error: any) {
    console.error('❌ API Error (POST /api/products/reorder):', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to reorder menu items' },
      { status: 500 }
    );
  }
}

export const POST = withObservability('/api/products/reorder', _POST);
