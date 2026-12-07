import { pool } from '@/lib/db';
import { getCurrentBusinessDate } from '@/lib/format';

export interface DateFilter {
  date_from?: string;
  date_to?: string;
}

/**
 * Helper to fetch restaurant info & current business date
 */
export async function getRestaurantContext(restaurantId: string) {
  const res = await pool.query(
    `SELECT * FROM restaurants WHERE id = $1 LIMIT 1`,
    [restaurantId]
  );
  if (res.rows.length === 0) {
    throw new Error('Restaurant not found');
  }
  const rest = res.rows[0];
  const currentBusinessDate = getCurrentBusinessDate(
    rest.timezone || 'Asia/Kolkata',
    rest.rollover_time || '00:00:00'
  );
  return { rest, currentBusinessDate };
}

