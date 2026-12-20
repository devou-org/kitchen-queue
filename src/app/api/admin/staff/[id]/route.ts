import { NextRequest, NextResponse } from 'next/server';
import { updateStaff, deleteStaff, getRestaurantBySlug } from '@/lib/db';
import { hashPassword } from '@/lib/auth';
import { requireAdmin } from '@/lib/auth';
import { withObservability } from '@/lib/observability';

async function _PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAdmin(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  if (!user.isAdmin && (!user.permissions || !user.permissions.includes('staff'))) {
    return NextResponse.json({ error: 'Forbidden: Insufficient permissions' }, { status: 403 });
  }

  try {
    const slug = request.headers.get('x-restaurant-slug') || 'demo';
    const restaurant = await getRestaurantBySlug(slug);
    if (!restaurant) {
      return NextResponse.json({ success: false, error: 'Restaurant not found' }, { status: 404 });
    }

    const { id } = await params;
    const body = await request.json();
    
    if (body.password && typeof body.password === 'string' && body.password.trim()) {
      body.password = await hashPassword(body.password.trim());
    } else {
      delete body.password;
    }

    const updated = await updateStaff(restaurant.id, id, body);
    return NextResponse.json({ success: true, data: updated });
  } catch (error: any) {
    if (error.message?.includes('staffs_email_key')) {
      return NextResponse.json({ success: false, error: 'User with this email already exists' }, { status: 400 });
    }
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

async function _DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAdmin(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  if (!user.isAdmin && (!user.permissions || !user.permissions.includes('staff'))) {
    return NextResponse.json({ error: 'Forbidden: Insufficient permissions' }, { status: 403 });
  }

  try {
    const slug = request.headers.get('x-restaurant-slug') || 'demo';
    const restaurant = await getRestaurantBySlug(slug);
    if (!restaurant) {
      return NextResponse.json({ success: false, error: 'Restaurant not found' }, { status: 404 });
    }

    const { id } = await params;
    await deleteStaff(restaurant.id, id);
    return NextResponse.json({ success: true });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export const PUT = withObservability('/api/admin/staff/[id]', _PUT);
export const DELETE = withObservability('/api/admin/staff/[id]', _DELETE);
