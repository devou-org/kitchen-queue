import { NextRequest, NextResponse } from 'next/server';
import { getProducts, createProduct, getRestaurantBySlug } from '@/lib/db';
import { requireAdmin } from '@/lib/auth';
import { calculateProductStatus } from '@/lib/validators';
import { withObservability } from '@/lib/observability';

async function resolveRestaurant(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const querySlug = searchParams.get('slug');
  const headerSlug = request.headers.get('x-restaurant-slug');

  let rawSlug = querySlug || headerSlug || '';
  if (rawSlug.startsWith('["') || rawSlug.startsWith("['")) {
    try {
      const parsed = JSON.parse(rawSlug);
      if (Array.isArray(parsed) && parsed[0]) rawSlug = parsed[0];
    } catch {
      // ignore
    }
  }
  const cleanSlug = rawSlug.replace(/[\[\]'"]/g, '').trim();

  if (cleanSlug) {
    const restaurant = await getRestaurantBySlug(cleanSlug);
    if (restaurant) return restaurant;
  }

  // Fallback to admin auth context if available
  try {
    const admin = await requireAdmin(request);
    if (admin?.restaurantSlug) {
      const restaurant = await getRestaurantBySlug(admin.restaurantSlug);
      if (restaurant) return restaurant;
    }
  } catch {
    // ignore
  }

  return await getRestaurantBySlug('demo');
}

async function _GET(request: NextRequest) {
  try {
    const restaurant = await resolveRestaurant(request);
    
    if (!restaurant) {
       return NextResponse.json({ success: false, error: 'Restaurant not found' }, { status: 404 });
    }

    const products = await getProducts(restaurant.id, true);
    return NextResponse.json({ success: true, data: products });
  } catch (error) {
    console.error('Get products error:', error);
    return NextResponse.json({ success: false, error: 'Failed to fetch products' }, { status: 500 });
  }
}

async function _POST(request: NextRequest) {
  try {
    const restaurant = await resolveRestaurant(request);
    
    if (!restaurant) {
       return NextResponse.json({ success: false, error: 'Restaurant not found' }, { status: 404 });
    }

    const admin = await requireAdmin(request);
    const hasProductsPerm = admin && (admin.isAdmin || (admin.permissions && (admin.permissions.includes('products') || admin.permissions.includes('*'))));
    if (!hasProductsPerm) {
      return NextResponse.json({ success: false, error: 'Forbidden - Insufficient permissions' }, { status: 403 });
    }

    const body = await request.json();
    const {
      name, description, price, image_url, stock_quantity, buffer_quantity,
      category, dietary_preference, counter, has_customizations, variants, customization_groups
    } = body;

    if (!name || !price || !category) {
      return NextResponse.json({ success: false, error: 'Name, price, and category are required' }, { status: 400 });
    }

    if (parseFloat(price) < 0) {
      return NextResponse.json({ success: false, error: 'Price cannot be negative' }, { status: 400 });
    }
    if (parseInt(stock_quantity) < 0 || parseInt(buffer_quantity) < 0) {
      return NextResponse.json({ success: false, error: 'Stock and buffer quantities cannot be negative' }, { status: 400 });
    }

    const trimmedName = name.trim();
    const existingProducts = await getProducts(restaurant.id);
    const isDuplicate = existingProducts.some((p: any) => p.name.toLowerCase() === trimmedName.toLowerCase());
    
    if (isDuplicate) {
      return NextResponse.json({ success: false, error: 'A product with this name already exists' }, { status: 400 });
    }

    const stock = parseInt(stock_quantity) || 0;
    const buffer = parseInt(buffer_quantity) || 5;
    const status = calculateProductStatus(stock, buffer);

    const product = await createProduct({
      restaurant_id: restaurant.id,
      name: name.trim(),
      description: description?.trim() || '',
      price: parseFloat(price),
      image_url: image_url?.trim() || '',
      stock_quantity: stock,
      buffer_quantity: buffer,
      status,
      category: category.trim(),
      dietary_preference: dietary_preference?.trim(),
      counter: counter?.trim() || null,
      has_customizations: Boolean(has_customizations),
      variants: Array.isArray(variants) ? variants : [],
      customization_groups: Array.isArray(customization_groups) ? customization_groups : [],
    });

    return NextResponse.json({
      success: true,
      data: product,
      message: 'Product created successfully',
    }, { status: 201 });
  } catch (error) {
    console.error('Create product error:', error);
    return NextResponse.json({ success: false, error: 'Failed to create product' }, { status: 500 });
  }
}

export const GET = withObservability('/api/products', _GET);
export const POST = withObservability('/api/products', _POST);
