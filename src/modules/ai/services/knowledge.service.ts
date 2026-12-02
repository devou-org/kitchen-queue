import { pool } from '@/lib/db';
import { getRestaurantContext } from './restaurant-context.service';

export async function searchRestaurantKnowledge(restaurantId: string, _params: { query?: string } = {}) {
  const { rest, currentBusinessDate } = await getRestaurantContext(restaurantId);

  const catRes = await pool.query(
    `SELECT DISTINCT category FROM products WHERE restaurant_id = $1 AND is_active = true`,
    [restaurantId]
  );

  const prodCountRes = await pool.query(
    `SELECT COUNT(*)::int as total_active_products FROM products WHERE restaurant_id = $1 AND is_active = true`,
    [restaurantId]
  );

  const staffRes = await pool.query(
    `SELECT id, name, role, email, is_active FROM staffs WHERE restaurant_id = $1`,
    [restaurantId]
  );

  return {
    restaurant_details: rest,
    restaurant_name: rest.name,
    slug: rest.slug,
    timezone: rest.timezone || 'Asia/Kolkata',
    rollover_time: rest.rollover_time || '00:00:00',
    current_business_date: currentBusinessDate,
    gst_configuration: {
      type: rest.gst_type,
      rate: Number(rest.gst_rate),
    },
    billing_tier: rest.billing_tier,
    billing_status: rest.billing_status,
    primary_color: rest.primary_color,
    secondary_color: rest.secondary_color,
    logo_url: rest.logo_url,
    total_active_products: Number(prodCountRes.rows[0]?.total_active_products || 0),
    menu_categories: catRes.rows.map(r => r.category),
    active_staff_count: staffRes.rows.length,
    staff_members: staffRes.rows.map(s => ({
      id: s.id,
      name: s.name,
      role: s.role,
      email: s.email,
      is_active: s.is_active,
    })),
  };
}

