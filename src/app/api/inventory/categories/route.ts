import { NextRequest, NextResponse } from 'next/server';
import { resolveRestaurantId } from '../helper';
import { pool } from '@/lib/db';
import { ensureDefaultCategoriesAndUnits } from '@/lib/inventory';
import { withObservability } from '@/lib/observability';

async function _GET(request: NextRequest) {
  try {
    const restaurantId = await resolveRestaurantId(request);
    if (!restaurantId) {
      return NextResponse.json({ success: false, error: 'Unauthorized or restaurant not found' }, { status: 401 });
    }

    await ensureDefaultCategoriesAndUnits(restaurantId);

    const res = await pool.query(
      `SELECT * FROM inventory_categories WHERE restaurant_id = $1 ORDER BY name ASC`,
      [restaurantId]
    );
    return NextResponse.json({ success: true, data: res.rows });
  } catch (error: any) {
    console.error('Get categories error:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

async function _POST(request: NextRequest) {
  try {
    const restaurantId = await resolveRestaurantId(request);
    if (!restaurantId) {
      return NextResponse.json({ success: false, error: 'Unauthorized or restaurant not found' }, { status: 401 });
    }

    const body = await request.json();
    if (!body.name || !body.name.trim()) {
      return NextResponse.json({ success: false, error: 'Category name is required' }, { status: 400 });
    }

    const res = await pool.query(
      `INSERT INTO inventory_categories (restaurant_id, name, description)
       VALUES ($1, $2, $3)
       ON CONFLICT (restaurant_id, name) DO UPDATE SET description = EXCLUDED.description
       RETURNING *`,
      [restaurantId, body.name.trim(), body.description?.trim() || null]
    );

    return NextResponse.json({ success: true, data: res.rows[0] });
  } catch (error: any) {
    console.error('Create category error:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

async function _PATCH(request: NextRequest) {
  try {
    const restaurantId = await resolveRestaurantId(request);
    if (!restaurantId) {
      return NextResponse.json({ success: false, error: 'Unauthorized or restaurant not found' }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const id = String(body?.id || '').trim();
    const name = String(body?.name || '').trim();

    if (!id || !name) {
      return NextResponse.json({ success: false, error: 'Category id and name are required' }, { status: 400 });
    }

    const dupCheck = await pool.query(
      `SELECT id FROM inventory_categories WHERE restaurant_id = $1 AND LOWER(name) = LOWER($2) AND id != $3 LIMIT 1`,
      [restaurantId, name, id]
    );
    if (dupCheck.rowCount && dupCheck.rowCount > 0) {
      return NextResponse.json({ success: false, error: `Category "${name}" already exists` }, { status: 409 });
    }

    const res = await pool.query(
      `UPDATE inventory_categories
       SET name = $1,
           description = COALESCE($2, description)
       WHERE restaurant_id = $3 AND id = $4
       RETURNING *`,
      [name, body?.description !== undefined ? (body.description?.trim() || null) : null, restaurantId, id]
    );

    if (res.rowCount === 0) {
      return NextResponse.json({ success: false, error: 'Category not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true, data: res.rows[0] });
  } catch (error: any) {
    console.error('Update inventory category error:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

async function _DELETE(request: NextRequest) {
  try {
    const restaurantId = await resolveRestaurantId(request);
    if (!restaurantId) {
      return NextResponse.json({ success: false, error: 'Unauthorized or restaurant not found' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    let categoryId = searchParams.get('id');

    if (!categoryId) {
      try {
        const body = await request.json();
        categoryId = body?.id || null;
      } catch {
        // no body
      }
    }

    if (!categoryId) {
      return NextResponse.json({ success: false, error: 'Category ID is required' }, { status: 400 });
    }

    // Set category_id to NULL on any linked inventory items
    await pool.query(
      `UPDATE inventory_items SET category_id = NULL WHERE restaurant_id = $1 AND category_id = $2`,
      [restaurantId, categoryId]
    );

    const res = await pool.query(
      `DELETE FROM inventory_categories WHERE restaurant_id = $1 AND id = $2 RETURNING *`,
      [restaurantId, categoryId]
    );

    if (res.rowCount === 0) {
      return NextResponse.json({ success: false, error: 'Category not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true, data: res.rows[0] });
  } catch (error: any) {
    console.error('Delete inventory category error:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export const GET = withObservability('/api/inventory/categories', _GET);
export const POST = withObservability('/api/inventory/categories', _POST);
export const PATCH = withObservability('/api/inventory/categories', _PATCH);
export const DELETE = withObservability('/api/inventory/categories', _DELETE);
