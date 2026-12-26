import { pool } from '@/lib/db';
import { getCurrentBusinessDate } from '@/lib/format';
import { getOrSetCache, invalidateCache } from '../cache/ttl-cache';

export interface DateFilter {
  date_from?: string;
  date_to?: string;
}

const CONTEXT_TTL_MS = 60_000;

export function invalidateRestaurantContext(restaurantId: string): void {
  invalidateCache(`ai:rest:${restaurantId}`);
}

/**
 * Helper to fetch restaurant info & current business date (cached 60s on globalThis).
 */
export async function getRestaurantContext(restaurantId: string) {
  const rest = await getOrSetCache(`ai:rest:${restaurantId}`, CONTEXT_TTL_MS, async () => {
    const res = await pool.query(
      `SELECT id, name, slug, currency, timezone, rollover_time, address, phone, email, gst_number, logo_url, primary_color, tagline
       FROM restaurants WHERE id = $1 LIMIT 1`,
      [restaurantId]
    );
    if (res.rows.length === 0) {
      throw new Error('Restaurant not found');
    }
    return res.rows[0];
  });

  const currentBusinessDate = getCurrentBusinessDate(
    rest.timezone || 'Asia/Kolkata',
    rest.rollover_time || '00:00:00'
  );
  return { rest, currentBusinessDate };
}

