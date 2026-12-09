import { TablesRepository, RestaurantTable } from './tables.repository';
import { pool } from '@/lib/db';
import { DateFilter, getRestaurantContext } from '@/modules/ai/services/restaurant-context.service';

export class TablesService {
  /**
   * Get all tables for a restaurant
   */
  static async getTables(restaurantId: string): Promise<RestaurantTable[]> {
    return await TablesRepository.getTablesByRestaurant(restaurantId);
  }

  /**
   * Create table with auto-generated QR code link
   */
  static async createTable(restaurantId: string, restaurantSlug: string, tableNumber: string, capacity: number): Promise<RestaurantTable> {
    const cleanTableNum = tableNumber.trim();
    
    // Check if table already exists
    const existing = await TablesRepository.getTableByNumber(restaurantId, cleanTableNum);
    if (existing) {
      throw new Error(`Table "${cleanTableNum}" already exists.`);
    }

    // Generate table-specific order link for QR Code
    const baseUrl = (process.env.NEXT_PUBLIC_URL || '').trim().replace(/\/+$/, '');
    const qrUrl = baseUrl
      ? `${baseUrl}/${restaurantSlug}/menu?table=${encodeURIComponent(cleanTableNum)}`
      : `/${restaurantSlug}/menu?table=${encodeURIComponent(cleanTableNum)}`;

    return await TablesRepository.createTable({
      restaurant_id: restaurantId,
      table_number: cleanTableNum,
      capacity: capacity || 4,
      qr_code_url: qrUrl
    });
  }

  /**
   * Update table details (table_number, capacity, status)
   */
  static async updateTable(
    tableId: string,
    restaurantId: string,
    restaurantSlug: string,
    data: { table_number?: string; capacity?: number; status?: 'AVAILABLE' | 'OCCUPIED' }
  ): Promise<RestaurantTable> {
    const existing = await TablesRepository.getTableById(tableId, restaurantId);
    if (!existing) throw new Error('Table not found');

    let cleanTableNum: string | undefined = undefined;
    let newQrUrl: string | undefined = undefined;

    if (data.table_number !== undefined) {
      cleanTableNum = data.table_number.trim();
      if (!cleanTableNum) {
        throw new Error('Table name/number cannot be empty');
      }

      if (cleanTableNum !== existing.table_number) {
        const duplicate = await TablesRepository.getTableByNumber(restaurantId, cleanTableNum);
        if (duplicate) {
          throw new Error(`Table "${cleanTableNum}" already exists.`);
        }

        const baseUrl = (process.env.NEXT_PUBLIC_URL || '').trim().replace(/\/+$/, '');
        newQrUrl = baseUrl
          ? `${baseUrl}/${restaurantSlug}/menu?table=${encodeURIComponent(cleanTableNum)}`
          : `/${restaurantSlug}/menu?table=${encodeURIComponent(cleanTableNum)}`;
      }
    }

    const table = await TablesRepository.updateTable(tableId, restaurantId, {
      table_number: cleanTableNum,
      capacity: data.capacity,
      status: data.status,
      qr_code_url: newQrUrl,
      old_table_number: cleanTableNum && cleanTableNum !== existing.table_number ? existing.table_number : undefined,
    });

    if (!table) throw new Error('Table not found');
    return table;
  }

  /**
   * Delete table
   */
  static async deleteTable(tableId: string, restaurantId: string): Promise<void> {
    const table = await TablesRepository.getTableById(tableId, restaurantId);
    if (!table) throw new Error('Table not found');

    if (table.status === 'OCCUPIED') {
      throw new Error(`Cannot delete Table #${table.table_number} while it is OCCUPIED. Please settle active orders first.`);
    }

    const deleted = await TablesRepository.deleteTable(tableId, restaurantId);
    if (!deleted) throw new Error('Table not found');
  }

  /**
   * Recheck table status: Sets table to OCCUPIED if active orders exist, or AVAILABLE if all orders are PAID/CANCELLED.
   */
  static async syncTableOccupancy(restaurantId: string, tableNumber: string): Promise<'AVAILABLE' | 'OCCUPIED'> {
    return await TablesRepository.reevaluateOccupancy(restaurantId, tableNumber);
  }

  /**
   * Merge one or more secondary tables into a primary table
   */
  static async mergeTables(
    restaurantId: string,
    primaryTableId: string,
    secondaryTableIds: string[]
  ): Promise<{ success: boolean; primaryTable: RestaurantTable; mergedTables: RestaurantTable[] }> {
    if (!primaryTableId || !primaryTableId.trim()) {
      throw new Error('Primary table is required');
    }

    if (!Array.isArray(secondaryTableIds) || secondaryTableIds.length === 0) {
      throw new Error('Please select at least one table to merge with');
    }

    const uniqueSecIds = Array.from(new Set(secondaryTableIds.filter(id => id && id.trim())));
    if (uniqueSecIds.includes(primaryTableId)) {
      throw new Error('Cannot merge a table into itself');
    }

    return await TablesRepository.mergeTables(restaurantId, primaryTableId, uniqueSecIds);
  }

  /**
   * Unmerge a table (detach secondary table or unmerge all secondary tables attached to primary)
   */
  static async unmergeTable(
    restaurantId: string,
    tableId: string
  ): Promise<{ success: boolean; unmergedCount: number }> {
    if (!tableId || !tableId.trim()) {
      throw new Error('Table ID is required for unmerge');
    }

    return await TablesRepository.unmergeTable(restaurantId, tableId);
  }

  // ============================================================================
  // TABLE ANALYTICS METHODS (Reused by TablesAIModule & API)
  // ============================================================================

  static async getTableOccupancy(restaurantId: string, params: DateFilter = {}) {
    const { currentBusinessDate } = await getRestaurantContext(restaurantId);
    const dateFrom = params.date_from || currentBusinessDate;
    const dateTo = params.date_to || currentBusinessDate;

    const totalRes = await pool.query(
      `SELECT COUNT(*)::int as total_tables FROM restaurant_tables WHERE restaurant_id = $1`,
      [restaurantId]
    );
    const totalTables = Number(totalRes.rows[0]?.total_tables || 0);

    const occupiedRes = await pool.query(
      `SELECT COUNT(DISTINCT t.id)::int as occupied_tables
       FROM restaurant_tables t
       WHERE t.restaurant_id = $1
         AND (
           t.status = 'OCCUPIED'
           OR EXISTS (
             SELECT 1 FROM orders o
             WHERE o.restaurant_id = $1
               AND (o.table_id = t.id OR o.table_number = t.table_number)
               AND o.status NOT IN ('CLOSED', 'CANCELLED', 'EXPIRED')
               AND o.business_date >= $2::date
               AND o.business_date <= $3::date
           )
           OR EXISTS (
             SELECT 1 FROM table_sessions ts
             WHERE ts.restaurant_id = $1
               AND ts.table_id = t.id
               AND ts.started_at::date <= $3::date
               AND (ts.ended_at IS NULL OR ts.ended_at::date >= $2::date)
           )
         )`,
      [restaurantId, dateFrom, dateTo]
    );

    const occupiedTables = Math.min(totalTables, Number(occupiedRes.rows[0]?.occupied_tables || 0));
    const availableTables = Math.max(0, totalTables - occupiedTables);
    const occupancyRate = totalTables > 0 ? Math.round((occupiedTables / totalTables) * 100 * 100) / 100 : 0;

    return {
      date_from: dateFrom,
      date_to: dateTo,
      total_tables: totalTables,
      occupied_tables: occupiedTables,
      available_tables: availableTables,
      occupancy_rate: occupancyRate,
    };
  }

  static async getTableTurnover(restaurantId: string, params: DateFilter = {}) {
    const { currentBusinessDate } = await getRestaurantContext(restaurantId);
    const dateFrom = params.date_from || currentBusinessDate;
    const dateTo = params.date_to || currentBusinessDate;

    const totalRes = await pool.query(
      `SELECT COUNT(*)::int as total_tables FROM restaurant_tables WHERE restaurant_id = $1`,
      [restaurantId]
    );
    const totalTables = Number(totalRes.rows[0]?.total_tables || 0);

    const sessionRes = await pool.query(
      `SELECT 
         COUNT(*)::int as completed_sessions,
         COALESCE(AVG(EXTRACT(EPOCH FROM (ended_at - started_at))/60), 0)::numeric as avg_minutes
       FROM table_sessions
       WHERE restaurant_id = $1
         AND status = 'CLOSED'
         AND ended_at IS NOT NULL
         AND started_at >= $2::date AND started_at < ($3::date + INTERVAL '1 day')`,
      [restaurantId, dateFrom, dateTo]
    );

    const completedSessions = Number(sessionRes.rows[0]?.completed_sessions || 0);
    const avgTurnTimeMinutes = Math.round(Number(sessionRes.rows[0]?.avg_minutes || 0) * 10) / 10;
    const turnoverRate = totalTables > 0 ? Math.round((completedSessions / totalTables) * 100) / 100 : 0;

    return {
      date_from: dateFrom,
      date_to: dateTo,
      total_tables: totalTables,
      completed_sessions: completedSessions,
      turnover_rate: turnoverRate,
      average_turn_time_minutes: avgTurnTimeMinutes,
    };
  }

  static async getAverageTableTurnTime(restaurantId: string, params: DateFilter = {}) {
    const { currentBusinessDate } = await getRestaurantContext(restaurantId);
    const dateFrom = params.date_from || currentBusinessDate;
    const dateTo = params.date_to || currentBusinessDate;

    const res = await pool.query(
      `SELECT 
         COALESCE(AVG(EXTRACT(EPOCH FROM (ended_at - started_at))/60), 0)::numeric as average_minutes,
         COALESCE(MIN(EXTRACT(EPOCH FROM (ended_at - started_at))/60), 0)::numeric as fastest_table_minutes,
         COALESCE(MAX(EXTRACT(EPOCH FROM (ended_at - started_at))/60), 0)::numeric as slowest_table_minutes,
         COUNT(*)::int as completed_sessions
       FROM table_sessions
       WHERE restaurant_id = $1
         AND status = 'CLOSED'
         AND ended_at IS NOT NULL
         AND started_at >= $2::date AND started_at < ($3::date + INTERVAL '1 day')`,
      [restaurantId, dateFrom, dateTo]
    );

    const row = res.rows[0];
    const count = Number(row?.completed_sessions || 0);

    return {
      date_from: dateFrom,
      date_to: dateTo,
      average_minutes: count > 0 ? Math.round(Number(row.average_minutes) * 10) / 10 : 0,
      fastest_table_minutes: count > 0 ? Math.round(Number(row.fastest_table_minutes) * 10) / 10 : 0,
      slowest_table_minutes: count > 0 ? Math.round(Number(row.slowest_table_minutes) * 10) / 10 : 0,
    };
  }

  static async getTableUtilization(restaurantId: string, params: DateFilter = {}) {
    const { currentBusinessDate } = await getRestaurantContext(restaurantId);
    const dateFrom = params.date_from || currentBusinessDate;
    const dateTo = params.date_to || currentBusinessDate;

    const totalRes = await pool.query(
      `SELECT COUNT(*)::int as total_tables FROM restaurant_tables WHERE restaurant_id = $1`,
      [restaurantId]
    );
    const totalTables = Number(totalRes.rows[0]?.total_tables || 0);

    const daysRes = await pool.query(
      `SELECT ($2::date - $1::date + 1)::int as num_days`,
      [dateFrom, dateTo]
    );
    const numDays = Math.max(1, Number(daysRes.rows[0]?.num_days || 1));
    const totalAvailableTableHours = Math.round(totalTables * numDays * 24 * 10) / 10;

    const occupiedRes = await pool.query(
      `SELECT 
         COALESCE(SUM(
           EXTRACT(EPOCH FROM (
             LEAST(COALESCE(ended_at, CURRENT_TIMESTAMP), ($3::date + INTERVAL '1 day')) - 
             GREATEST(started_at, $2::date)
           ))/3600
         ), 0)::numeric as occupied_hours
       FROM table_sessions
       WHERE restaurant_id = $1
         AND started_at < ($3::date + INTERVAL '1 day')
         AND (ended_at IS NULL OR ended_at >= $2::date)`,
      [restaurantId, dateFrom, dateTo]
    );

    const occupiedTableHours = Math.round(Number(occupiedRes.rows[0]?.occupied_hours || 0) * 10) / 10;
    const utilizationRate = totalAvailableTableHours > 0
      ? Math.min(100, Math.round((occupiedTableHours / totalAvailableTableHours) * 100 * 100) / 100)
      : 0;

    return {
      date_from: dateFrom,
      date_to: dateTo,
      total_available_table_hours: totalAvailableTableHours,
      occupied_table_hours: occupiedTableHours,
      utilization_rate: utilizationRate,
    };
  }

  static async getTableUsageByHour(restaurantId: string, params: DateFilter = {}) {
    const { rest, currentBusinessDate } = await getRestaurantContext(restaurantId);
    const dateFrom = params.date_from || currentBusinessDate;
    const dateTo = params.date_to || currentBusinessDate;
    const tz = (rest?.timezone || '').trim() || 'Asia/Kolkata';

    const totalRes = await pool.query(
      `SELECT COUNT(*)::int as total_tables FROM restaurant_tables WHERE restaurant_id = $1`,
      [restaurantId]
    );
    const totalTables = Number(totalRes.rows[0]?.total_tables || 0);

    const daysRes = await pool.query(
      `SELECT ($2::date - $1::date + 1)::int as num_days`,
      [dateFrom, dateTo]
    );
    const numDays = Math.max(1, Number(daysRes.rows[0]?.num_days || 1));

    const res = await pool.query(
      `SELECT 
         EXTRACT(HOUR FROM (started_at AT TIME ZONE $4))::int as hour,
         COUNT(*)::int as sessions
       FROM table_sessions
       WHERE restaurant_id = $1
         AND (started_at AT TIME ZONE $4)::date >= $2::date
         AND (started_at AT TIME ZONE $4)::date <= $3::date
       GROUP BY EXTRACT(HOUR FROM (started_at AT TIME ZONE $4))
       ORDER BY hour ASC`,
      [restaurantId, dateFrom, dateTo, tz]
    );

    const hourMap = new Map<number, number>();
    res.rows.forEach(r => hourMap.set(r.hour, Number(r.sessions)));

    const usageList = [];
    for (let h = 0; h < 24; h++) {
      const sessions = hourMap.get(h) || 0;
      const occupancyRate = (totalTables * numDays) > 0
        ? Math.min(100, Math.round((sessions / (totalTables * numDays)) * 100 * 100) / 100)
        : 0;
      usageList.push({
        hour: h,
        sessions,
        occupancy_rate: occupancyRate,
      });
    }

    return usageList;
  }

  static async getTablePerformance(restaurantId: string, params: DateFilter = {}) {
    const { currentBusinessDate } = await getRestaurantContext(restaurantId);
    const dateFrom = params.date_from || currentBusinessDate;
    const dateTo = params.date_to || currentBusinessDate;

    const res = await pool.query(
      `SELECT 
         t.id as table_id,
         t.table_number,
         t.capacity,
         COUNT(DISTINCT ts.id)::int as sessions,
         COALESCE(SUM(o.total_price) FILTER (WHERE o.is_paid = true AND o.status != 'CANCELLED'), 0)::numeric as revenue,
         COALESCE(AVG(ts.party_size), 0)::numeric as average_party_size,
         COALESCE(AVG(EXTRACT(EPOCH FROM (ts.ended_at - ts.started_at))/60) FILTER (WHERE ts.status = 'CLOSED' AND ts.ended_at IS NOT NULL), 0)::numeric as avg_turn_time
       FROM restaurant_tables t
       LEFT JOIN table_sessions ts ON ts.table_id = t.id
         AND ts.started_at >= $2::date AND ts.started_at < ($3::date + INTERVAL '1 day')
       LEFT JOIN orders o ON (o.table_session_id = ts.id OR (o.table_id = t.id AND o.table_session_id IS NULL) OR (o.table_number = t.table_number AND o.table_session_id IS NULL))
         AND o.business_date >= $2::date AND o.business_date <= $3::date
       WHERE t.restaurant_id = $1
       GROUP BY t.id, t.table_number, t.capacity
       ORDER BY 
         CASE 
           WHEN t.table_number ~ '^[0-9]+$' THEN t.table_number::integer 
           ELSE 999999 
         END ASC, 
         t.table_number ASC`,
      [restaurantId, dateFrom, dateTo]
    );

    return res.rows.map(r => ({
      table_id: r.table_id,
      table_number: r.table_number,
      capacity: Number(r.capacity),
      sessions: Number(r.sessions),
      revenue: Math.round(Number(r.revenue) * 100) / 100,
      average_party_size: Math.round(Number(r.average_party_size) * 10) / 10,
      average_turn_time_minutes: Math.round(Number(r.avg_turn_time) * 10) / 10,
    }));
  }

  static async getTopTablesByRevenue(restaurantId: string, params: DateFilter & { limit?: number } = {}) {
    const { currentBusinessDate } = await getRestaurantContext(restaurantId);
    const dateFrom = params.date_from || currentBusinessDate;
    const dateTo = params.date_to || currentBusinessDate;
    const limit = Math.min(params.limit || 10, 50);

    const res = await pool.query(
      `SELECT 
         t.table_number,
         COALESCE(SUM(o.total_price) FILTER (WHERE o.is_paid = true AND o.status != 'CANCELLED'), 0)::numeric as revenue
       FROM restaurant_tables t
       LEFT JOIN table_sessions ts ON ts.table_id = t.id
         AND ts.started_at >= $2::date AND ts.started_at < ($3::date + INTERVAL '1 day')
       LEFT JOIN orders o ON (o.table_session_id = ts.id OR (o.table_id = t.id AND o.table_session_id IS NULL))
         AND o.business_date >= $2::date AND o.business_date <= $3::date
       WHERE t.restaurant_id = $1
       GROUP BY t.id, t.table_number
       ORDER BY revenue DESC
       LIMIT $4`,
      [restaurantId, dateFrom, dateTo, limit]
    );

    return res.rows.map(r => ({
      table_number: r.table_number,
      revenue: Math.round(Number(r.revenue) * 100) / 100,
    }));
  }

  static async getBottomTablesByRevenue(restaurantId: string, params: DateFilter & { limit?: number } = {}) {
    const { currentBusinessDate } = await getRestaurantContext(restaurantId);
    const dateFrom = params.date_from || currentBusinessDate;
    const dateTo = params.date_to || currentBusinessDate;
    const limit = Math.min(params.limit || 10, 50);

    const res = await pool.query(
      `SELECT 
         t.table_number,
         COALESCE(SUM(o.total_price) FILTER (WHERE o.is_paid = true AND o.status != 'CANCELLED'), 0)::numeric as revenue
       FROM restaurant_tables t
       LEFT JOIN table_sessions ts ON ts.table_id = t.id
         AND ts.started_at >= $2::date AND ts.started_at < ($3::date + INTERVAL '1 day')
       LEFT JOIN orders o ON (o.table_session_id = ts.id OR (o.table_id = t.id AND o.table_session_id IS NULL))
         AND o.business_date >= $2::date AND o.business_date <= $3::date
       WHERE t.restaurant_id = $1
       GROUP BY t.id, t.table_number
       ORDER BY revenue ASC
       LIMIT $4`,
      [restaurantId, dateFrom, dateTo, limit]
    );

    return res.rows.map(r => ({
      table_number: r.table_number,
      revenue: Math.round(Number(r.revenue) * 100) / 100,
    }));
  }

  static async getTableCapacityPerformance(restaurantId: string, params: DateFilter = {}) {
    const { currentBusinessDate } = await getRestaurantContext(restaurantId);
    const dateFrom = params.date_from || currentBusinessDate;
    const dateTo = params.date_to || currentBusinessDate;

    const res = await pool.query(
      `SELECT 
         t.table_number,
         t.capacity,
         COALESCE(AVG(ts.party_size), 0)::numeric as average_party_size
       FROM restaurant_tables t
       LEFT JOIN table_sessions ts ON ts.table_id = t.id
         AND ts.started_at >= $2::date AND ts.started_at < ($3::date + INTERVAL '1 day')
       WHERE t.restaurant_id = $1
       GROUP BY t.id, t.table_number, t.capacity
       ORDER BY 
         CASE 
           WHEN t.table_number ~ '^[0-9]+$' THEN t.table_number::integer 
           ELSE 999999 
         END ASC, 
         t.table_number ASC`,
      [restaurantId, dateFrom, dateTo]
    );

    return res.rows.map(r => {
      const capacity = Number(r.capacity || 4);
      const avgPartySize = Math.round(Number(r.average_party_size) * 10) / 10;
      const seatUtil = capacity > 0 ? Math.min(100, Math.round((avgPartySize / capacity) * 100 * 10) / 10) : 0;
      return {
        table_number: r.table_number,
        capacity,
        average_party_size: avgPartySize,
        seat_utilization: seatUtil,
      };
    });
  }

  static async getRevenuePerTableHour(restaurantId: string, params: DateFilter = {}) {
    const { currentBusinessDate } = await getRestaurantContext(restaurantId);
    const dateFrom = params.date_from || currentBusinessDate;
    const dateTo = params.date_to || currentBusinessDate;

    const revRes = await pool.query(
      `SELECT COALESCE(SUM(total_price) FILTER (WHERE is_paid = true AND status != 'CANCELLED'), 0)::numeric as total_revenue
       FROM orders
       WHERE restaurant_id = $1
         AND table_id IS NOT NULL
         AND business_date >= $2::date AND business_date <= $3::date`,
      [restaurantId, dateFrom, dateTo]
    );
    const totalRevenue = Math.round(Number(revRes.rows[0]?.total_revenue || 0) * 100) / 100;

    const hoursRes = await pool.query(
      `SELECT 
         COALESCE(SUM(
           EXTRACT(EPOCH FROM (
             LEAST(COALESCE(ended_at, CURRENT_TIMESTAMP), ($3::date + INTERVAL '1 day')) - 
             GREATEST(started_at, $2::date)
           ))/3600
         ), 0)::numeric as occupied_hours
       FROM table_sessions
       WHERE restaurant_id = $1
         AND started_at < ($3::date + INTERVAL '1 day')
         AND (ended_at IS NULL OR ended_at >= $2::date)`,
      [restaurantId, dateFrom, dateTo]
    );
    const occupiedTableHours = Math.round(Number(hoursRes.rows[0]?.occupied_hours || 0) * 10) / 10;
    const revPerTableHour = occupiedTableHours > 0
      ? Math.round((totalRevenue / occupiedTableHours) * 100) / 100
      : 0;

    return {
      date_from: dateFrom,
      date_to: dateTo,
      total_revenue: totalRevenue,
      occupied_table_hours: occupiedTableHours,
      revenue_per_table_hour: revPerTableHour,
    };
  }
}

