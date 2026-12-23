import { NextRequest, NextResponse } from 'next/server';
import { getRestaurantBySlug, getRestaurantModules } from '@/lib/db';
import { withObservability } from '@/lib/observability';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

/**
 * GET /api/restaurant
 * Returns current tenant's public info (id, name, slug, logo_url).
 * The restaurant is resolved from x-restaurant-slug injected by middleware.
 */
async function _GET(request: NextRequest) {
  try {
    const slug = request.headers.get('x-restaurant-slug') || 'demo';
    const restaurant = await getRestaurantBySlug(slug);

    if (!restaurant) {
      return NextResponse.json({ success: false, error: 'Restaurant not found' }, { status: 404 });
    }

    const moduleRows = await getRestaurantModules(restaurant.id);
    const modules = (moduleRows || []).reduce((acc: Record<string, boolean>, row: any) => {
      acc[row.module_name] = !!row.is_enabled;
      return acc;
    }, {} as Record<string, boolean>);

    return NextResponse.json({
      success: true,
      data: {
        id: restaurant.id,
        name: restaurant.name,
        slug: restaurant.slug,
        logo_url: restaurant.logo_url,
        primary_color: restaurant.primary_color,
        secondary_color: restaurant.secondary_color,
        menu_layout: restaurant.menu_layout || 'LIST',
        menu_title: restaurant.menu_title || "Today's Specials",
        menu_description: restaurant.menu_description || "Hand-curated coastal delicacies prepared with traditional recipes.",
        bill_footer_message: restaurant.bill_footer_message || null,
        bill_header_display: restaurant.bill_header_display || 'BOTH',
        address: restaurant.address,
        phone: restaurant.phone,
        timezone: restaurant.timezone,
        opening_time: restaurant.opening_time,
        closing_time: restaurant.closing_time,
        rollover_time: restaurant.rollover_time,
        billing_status: restaurant.billing_status,
        gst_type: restaurant.gst_type,
        gst_number: restaurant.gst_number,
        gst_rate: restaurant.gst_rate,
        country: restaurant.country || 'India',
        country_code: restaurant.country_code || 'IN',
        state: restaurant.state || 'Kerala',
        state_code: restaurant.state_code || 'KL',
        district: restaurant.district || 'Kannur',
        city: restaurant.city || 'Thalassery',
        latitude: restaurant.latitude ? Number(restaurant.latitude) : null,
        longitude: restaurant.longitude ? Number(restaurant.longitude) : null,
        kitchen_mode: restaurant.kitchen_mode || 'KOT',
        bill_printer_name: restaurant.bill_printer_name || 'POS-80C',
        bill_printer_type: restaurant.bill_printer_type || 'DEFAULT',
        bill_printer_address: restaurant.bill_printer_address || null,
        selected_product: restaurant.selected_product,
        billing_tier: restaurant.billing_tier,
        // Derived channel name so clients don't have to construct it themselves
        pusher_channel: `queue-channel-${restaurant.id}`,
        modules,
      },
    }, {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
      },
    });
  } catch (error) {
    console.error('Get restaurant error:', error);
    return NextResponse.json({ success: false, error: 'Failed to fetch restaurant' }, { status: 500 });
  }
}

export const GET = withObservability('/api/restaurant', _GET);
