import { pool } from '@/lib/db';
import { getRestaurantContext } from './restaurant-context.service';

export function formatSecondsToHHMM(seconds: number | null | undefined): string {
  const num = Number(seconds);
  if (!Number.isFinite(num) || num <= 0) return '00:00';
  const totalMinutes = Math.round(num / 60);
  const hrs = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

function shiftDate(yyyyMmDd: string, deltaDays: number): string {
  const d = new Date(`${yyyyMmDd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().split('T')[0];
}

function diffDaysInclusive(dateFrom: string, dateTo: string): number {
  const a = new Date(`${dateFrom}T00:00:00Z`).getTime();
  const b = new Date(`${dateTo}T00:00:00Z`).getTime();
  return Math.max(1, Math.round((b - a) / 86400000) + 1);
}

function formatMetricStats(row: any, prefix: string) {
  return {
    avg: formatSecondsToHHMM(row?.[`${prefix}_avg`]),
    min: formatSecondsToHHMM(row?.[`${prefix}_min`]),
    max: formatSecondsToHHMM(row?.[`${prefix}_max`]),
    median: formatSecondsToHHMM(row?.[`${prefix}_median`]),
  };
}

export class OperationsAnalyticsService {
  static async getOrderAndKitchenTimingAnalytics(
    restaurantId: string,
    params: { date_from?: string; date_to?: string; expected_prep_minutes?: number } = {}
  ) {
    const { rest, currentBusinessDate } = await getRestaurantContext(restaurantId);
    const dateFrom = params.date_from || currentBusinessDate;
    const dateTo = params.date_to || currentBusinessDate;
    const tz = (rest?.timezone || '').trim() || 'Asia/Kolkata';
    const expectedPrepMin = Math.max(1, Number(params.expected_prep_minutes || 20));
    const expectedPrepSec = expectedPrepMin * 60;

    const spanDays = diffDaysInclusive(dateFrom, dateTo);
    const prevTo = shiftDate(dateFrom, -1);
    const prevFrom = shiftDate(prevTo, -(spanDays - 1));

    const [lifecycleRes, prevRes, itemsRes, categoriesRes, hourlyRes, outliersRes] = await Promise.all([
      pool.query(
        `WITH base AS (
          SELECT
            o.id,
            GREATEST(0, EXTRACT(EPOCH FROM (o.pending_at - o.created_at))) AS accept_s,
            GREATEST(0, EXTRACT(EPOCH FROM (o.preparing_at - COALESCE(o.pending_at, o.created_at)))) AS to_prep_s,
            GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(o.served_at, o.closed_at) - o.preparing_at))) AS prep_s,
            GREATEST(0, EXTRACT(EPOCH FROM (o.closed_at - o.served_at))) AS serve_to_close_s,
            COALESCE(
              o.running_duration_seconds::numeric,
              GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(o.closed_at, o.served_at) - COALESCE(o.pending_at, o.created_at))))
            ) AS total_s,
            GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(o.served_at, o.closed_at) - COALESCE(o.pending_at, o.created_at)))) AS wait_s
          FROM orders o
          WHERE o.restaurant_id = $1
            AND o.business_date BETWEEN $2 AND $3
            AND o.status NOT IN ('CANCELLED', 'EXPIRED')
        )
        SELECT
          COUNT(*)::int AS total_orders,
          COUNT(*) FILTER (WHERE wait_s IS NOT NULL AND wait_s <= $4)::int AS on_time_count,
          COUNT(*) FILTER (WHERE wait_s IS NOT NULL AND wait_s > $4)::int AS delayed_count,
          AVG(accept_s) AS accept_avg, MIN(accept_s) AS accept_min, MAX(accept_s) AS accept_max,
          PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY accept_s) AS accept_median,
          AVG(to_prep_s) AS to_prep_avg, MIN(to_prep_s) AS to_prep_min, MAX(to_prep_s) AS to_prep_max,
          PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY to_prep_s) AS to_prep_median,
          AVG(prep_s) AS prep_avg, MIN(prep_s) AS prep_min, MAX(prep_s) AS prep_max,
          PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY prep_s) AS prep_median,
          AVG(serve_to_close_s) AS serve_avg, MIN(serve_to_close_s) AS serve_min, MAX(serve_to_close_s) AS serve_max,
          PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY serve_to_close_s) AS serve_median,
          AVG(total_s) AS total_avg, MIN(total_s) AS total_min, MAX(total_s) AS total_max,
          PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY total_s) AS total_median,
          AVG(wait_s) AS wait_avg, MIN(wait_s) AS wait_min, MAX(wait_s) AS wait_max,
          PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY wait_s) AS wait_median
        FROM base`,
        [restaurantId, dateFrom, dateTo, expectedPrepSec]
      ),
      pool.query(
        `SELECT
          COUNT(*)::int AS total_orders,
          AVG(GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(o.served_at, o.closed_at) - COALESCE(o.pending_at, o.created_at))))) AS prev_wait_avg,
          AVG(GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(o.served_at, o.closed_at) - o.preparing_at)))) AS prev_prep_avg
        FROM orders o
        WHERE o.restaurant_id = $1
          AND o.business_date BETWEEN $2 AND $3
          AND o.status NOT IN ('CANCELLED', 'EXPIRED')`,
        [restaurantId, prevFrom, prevTo]
      ),
      pool.query(
        `SELECT
          p.name AS item_name,
          COALESCE(p.category, 'General') AS category,
          COUNT(oi.id)::int AS item_orders,
          AVG(GREATEST(0, EXTRACT(EPOCH FROM (
            COALESCE(oi.ready_at, oi.served_at, o.served_at, o.closed_at) - COALESCE(oi.prepared_at, o.preparing_at, o.pending_at, o.created_at)
          )))) AS avg_prep_s,
          COUNT(*) FILTER (
            WHERE EXTRACT(EPOCH FROM (
              COALESCE(oi.ready_at, oi.served_at, o.served_at, o.closed_at) - COALESCE(oi.prepared_at, o.preparing_at, o.pending_at, o.created_at)
            )) > $4
          )::int AS delayed_count
        FROM order_items oi
        JOIN orders o ON o.id = oi.order_id
        LEFT JOIN products p ON p.id = oi.product_id
        WHERE o.restaurant_id = $1
          AND o.business_date BETWEEN $2 AND $3
          AND o.status NOT IN ('CANCELLED', 'EXPIRED')
          AND COALESCE(oi.status, 'PENDING') != 'CANCELLED'
          AND COALESCE(oi.ready_at, oi.served_at, o.served_at, o.closed_at) IS NOT NULL
        GROUP BY p.name, p.category
        HAVING COUNT(oi.id) >= 1
        ORDER BY avg_prep_s DESC NULLS LAST
        LIMIT 10`,
        [restaurantId, dateFrom, dateTo, expectedPrepSec]
      ),
      pool.query(
        `SELECT
          COALESCE(p.category, 'General') AS category,
          COUNT(oi.id)::int AS item_orders,
          AVG(GREATEST(0, EXTRACT(EPOCH FROM (
            COALESCE(oi.ready_at, oi.served_at, o.served_at, o.closed_at) - COALESCE(oi.prepared_at, o.preparing_at, o.pending_at, o.created_at)
          )))) AS avg_prep_s
        FROM order_items oi
        JOIN orders o ON o.id = oi.order_id
        LEFT JOIN products p ON p.id = oi.product_id
        WHERE o.restaurant_id = $1
          AND o.business_date BETWEEN $2 AND $3
          AND o.status NOT IN ('CANCELLED', 'EXPIRED')
          AND COALESCE(oi.status, 'PENDING') != 'CANCELLED'
          AND COALESCE(oi.ready_at, oi.served_at, o.served_at, o.closed_at) IS NOT NULL
        GROUP BY COALESCE(p.category, 'General')
        ORDER BY avg_prep_s DESC NULLS LAST`,
        [restaurantId, dateFrom, dateTo]
      ),
      pool.query(
        `SELECT
          EXTRACT(HOUR FROM (COALESCE(o.pending_at, o.created_at) AT TIME ZONE $4))::int AS hour,
          COUNT(*)::int AS order_count,
          AVG(GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(o.served_at, o.closed_at) - COALESCE(o.pending_at, o.created_at))))) AS avg_wait_s,
          AVG(GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(o.served_at, o.closed_at) - o.preparing_at)))) AS avg_prep_s
        FROM orders o
        WHERE o.restaurant_id = $1
          AND o.business_date BETWEEN $2 AND $3
          AND o.status NOT IN ('CANCELLED', 'EXPIRED')
        GROUP BY 1
        ORDER BY avg_wait_s DESC NULLS LAST, order_count DESC
        LIMIT 8`,
        [restaurantId, dateFrom, dateTo, tz]
      ),
      pool.query(
        `SELECT
          o.ticket_number,
          o.table_number,
          o.status,
          GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(o.served_at, o.closed_at, NOW()) - COALESCE(o.pending_at, o.created_at)))) AS wait_s
        FROM orders o
        WHERE o.restaurant_id = $1
          AND o.business_date BETWEEN $2 AND $3
          AND o.status NOT IN ('CANCELLED', 'EXPIRED')
          AND EXTRACT(EPOCH FROM (COALESCE(o.served_at, o.closed_at, NOW()) - COALESCE(o.pending_at, o.created_at))) > $4
        ORDER BY wait_s DESC
        LIMIT 5`,
        [restaurantId, dateFrom, dateTo, expectedPrepSec]
      ),
    ]);

    const lc = lifecycleRes.rows[0] || {};
    const totalOrders = Number(lc.total_orders || 0);
    const onTimeCount = Number(lc.on_time_count || 0);
    const delayedCount = Number(lc.delayed_count || 0);
    const evaluatedCount = onTimeCount + delayedCount;

    const prev = prevRes.rows[0] || {};
    const currWaitAvg = Number(lc.wait_avg || 0);
    const prevWaitAvg = Number(prev.prev_wait_avg || 0);
    const waitChangePct =
      prevWaitAvg > 0 ? Math.round(((currWaitAvg - prevWaitAvg) / prevWaitAvg) * 1000) / 10 : null;

    return {
      date_from: dateFrom,
      date_to: dateTo,
      previous_period: { date_from: prevFrom, date_to: prevTo },
      time_format: 'HH:MM',
      expected_prep_threshold: formatSecondsToHHMM(expectedPrepSec),
      sample_size: totalOrders,
      has_sufficient_data: totalOrders >= 3,
      lifecycle_durations: {
        placement_to_acceptance: formatMetricStats(lc, 'accept'),
        acceptance_to_prep_start: formatMetricStats(lc, 'to_prep'),
        kitchen_prep_duration: formatMetricStats(lc, 'prep'),
        serving_to_close_duration: formatMetricStats(lc, 'serve'),
        customer_waiting_time: formatMetricStats(lc, 'wait'),
        total_order_completion: formatMetricStats(lc, 'total'),
      },
      on_time_vs_delayed: {
        evaluated_orders: evaluatedCount,
        on_time_count: onTimeCount,
        delayed_count: delayedCount,
        on_time_pct: evaluatedCount > 0 ? Math.round((onTimeCount / evaluatedCount) * 1000) / 10 : 0,
        delayed_pct: evaluatedCount > 0 ? Math.round((delayedCount / evaluatedCount) * 1000) / 10 : 0,
      },
      period_comparison: {
        current_avg_wait: formatSecondsToHHMM(currWaitAvg),
        previous_avg_wait: formatSecondsToHHMM(prevWaitAvg),
        wait_time_change_pct: waitChangePct,
        previous_avg_prep: formatSecondsToHHMM(prev.prev_prep_avg),
      },
      kitchen_by_item: itemsRes.rows.map((r) => ({
        item_name: r.item_name || 'Unknown Item',
        category: r.category,
        orders: Number(r.item_orders || 0),
        avg_prep_time: formatSecondsToHHMM(r.avg_prep_s),
        delayed_count: Number(r.delayed_count || 0),
      })),
      kitchen_by_category: categoriesRes.rows.map((r) => ({
        category: r.category,
        orders: Number(r.item_orders || 0),
        avg_prep_time: formatSecondsToHHMM(r.avg_prep_s),
      })),
      peak_bottleneck_hours: hourlyRes.rows.map((r) => ({
        hour_window: `${String(r.hour).padStart(2, '0')}:00–${String((Number(r.hour) + 1) % 24).padStart(2, '0')}:00`,
        order_count: Number(r.order_count || 0),
        avg_wait_time: formatSecondsToHHMM(r.avg_wait_s),
        avg_prep_time: formatSecondsToHHMM(r.avg_prep_s),
      })),
      delayed_order_outliers: outliersRes.rows.map((r) => ({
        ticket_number: r.ticket_number,
        table_number: r.table_number || 'Takeaway',
        status: r.status,
        wait_time: formatSecondsToHHMM(r.wait_s),
      })),
    };
  }

  static async getTableOperationsInsights(
    restaurantId: string,
    params: { date_from?: string; date_to?: string } = {}
  ) {
    const { rest, currentBusinessDate } = await getRestaurantContext(restaurantId);
    const dateFrom = params.date_from || currentBusinessDate;
    const dateTo = params.date_to || currentBusinessDate;
    const tz = (rest?.timezone || '').trim() || 'Asia/Kolkata';
    const numDays = diffDaysInclusive(dateFrom, dateTo);

    const [summaryRes, perTableRes] = await Promise.all([
      pool.query(
        `WITH tbl_counts AS (
          SELECT
            COUNT(*)::int AS total_tables,
            COUNT(*) FILTER (WHERE status = 'OCCUPIED')::int AS currently_occupied
          FROM restaurant_tables
          WHERE restaurant_id = $1
        ),
        sess AS (
          SELECT
            ts.id,
            GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(ts.ended_at, NOW()) - ts.started_at))) AS occ_s
          FROM table_sessions ts
          WHERE ts.restaurant_id = $1
            AND (ts.started_at AT TIME ZONE $4)::date BETWEEN $2::date AND $3::date
        ),
        ords AS (
          SELECT
            COUNT(*)::int AS total_orders,
            COUNT(DISTINCT EXTRACT(HOUR FROM (COALESCE(o.pending_at, o.created_at) AT TIME ZONE $4)))::int AS active_hours
          FROM orders o
          WHERE o.restaurant_id = $1
            AND o.business_date BETWEEN $2 AND $3
            AND o.status NOT IN ('CANCELLED', 'EXPIRED')
            AND o.table_number IS NOT NULL AND o.table_number != ''
        )
        SELECT
          (SELECT total_tables FROM tbl_counts) AS total_tables,
          (SELECT currently_occupied FROM tbl_counts) AS currently_occupied,
          (SELECT COUNT(*)::int FROM sess) AS total_sessions,
          (SELECT AVG(occ_s) FROM sess) AS occ_avg,
          (SELECT MIN(occ_s) FROM sess) AS occ_min,
          (SELECT MAX(occ_s) FROM sess) AS occ_max,
          (SELECT PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY occ_s) FROM sess) AS occ_median,
          (SELECT COALESCE(SUM(occ_s), 0) FROM sess) AS total_occupied_s,
          (SELECT total_orders FROM ords) AS total_dine_in_orders,
          (SELECT active_hours FROM ords) AS active_hours`,
        [restaurantId, dateFrom, dateTo, tz]
      ),
      pool.query(
        `SELECT
          t.table_number,
          t.capacity,
          t.status AS current_status,
          COUNT(DISTINCT ts.id)::int AS sessions_count,
          AVG(GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(ts.ended_at, NOW()) - ts.started_at)))) AS avg_occ_s,
          COUNT(DISTINCT o.id)::int AS orders_count,
          COALESCE(SUM(DISTINCT o.total_price), 0)::numeric AS revenue,
          AVG(GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(o.served_at, o.closed_at) - COALESCE(o.pending_at, o.created_at))))) AS avg_wait_s,
          AVG(GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(o.served_at, o.closed_at) - o.preparing_at)))) AS avg_prep_s,
          AVG(GREATEST(0, EXTRACT(EPOCH FROM (o.closed_at - o.served_at)))) AS avg_serve_s
        FROM restaurant_tables t
        LEFT JOIN table_sessions ts
          ON ts.table_id = t.id
          AND ts.started_at::date BETWEEN $2::date AND $3::date
        LEFT JOIN orders o
          ON o.restaurant_id = t.restaurant_id
          AND (o.table_session_id = ts.id OR (o.table_id = t.id AND o.business_date BETWEEN $2 AND $3))
          AND o.status NOT IN ('CANCELLED', 'EXPIRED')
        WHERE t.restaurant_id = $1
        GROUP BY t.id, t.table_number, t.capacity, t.status
        ORDER BY revenue DESC, orders_count DESC, t.table_number ASC`,
        [restaurantId, dateFrom, dateTo]
      ),
    ]);

    const s = summaryRes.rows[0] || {};
    const totalTables = Number(s.total_tables || 0);
    const totalSessions = Number(s.total_sessions || 0);
    const totalOrders = Number(s.total_dine_in_orders || 0);
    const activeHours = Math.max(1, Number(s.active_hours || 1));
    const totalOccupiedHours = Number(s.total_occupied_s || 0) / 3600;
    const availableHours = Math.max(1, totalTables * 12 * numDays);
    const overallOccAvg = Number(s.occ_avg || 0);

    const tables = perTableRes.rows.map((r) => {
      const sessionsCount = Number(r.sessions_count || 0);
      const ordersCount = Number(r.orders_count || 0);
      const avgOccS = Number(r.avg_occ_s || 0);
      const isLongAnomaly = overallOccAvg > 0 && avgOccS > overallOccAvg * 1.4 && sessionsCount >= 1;
      const tblUtilPct = Math.min(100, Math.round(((avgOccS * sessionsCount) / 3600 / Math.max(1, 12 * numDays)) * 1000) / 10);

      return {
        table_number: r.table_number,
        capacity: Number(r.capacity || 4),
        current_status: r.current_status,
        sessions_count: sessionsCount,
        orders_count: ordersCount,
        orders_per_day: Math.round((ordersCount / numDays) * 10) / 10,
        turnover_rate: Math.round((sessionsCount / numDays) * 10) / 10,
        utilization_pct: tblUtilPct,
        revenue: Math.round(Number(r.revenue || 0) * 100) / 100,
        avg_wait_time: formatSecondsToHHMM(r.avg_wait_s),
        avg_prep_time: formatSecondsToHHMM(r.avg_prep_s),
        avg_serving_time: formatSecondsToHHMM(r.avg_serve_s),
        avg_occupancy_duration: formatSecondsToHHMM(avgOccS),
        is_long_occupancy_anomaly: isLongAnomaly,
      };
    });

    return {
      date_from: dateFrom,
      date_to: dateTo,
      time_format: 'HH:MM',
      sample_size: Math.max(totalSessions, totalOrders),
      has_sufficient_data: totalSessions >= 2 || totalOrders >= 3,
      overview: {
        total_tables: totalTables,
        currently_occupied: Number(s.currently_occupied || 0),
        total_sessions: totalSessions,
        total_dine_in_orders: totalOrders,
        orders_per_hour: Math.round((totalOrders / activeHours) * 10) / 10,
        table_turnover_rate: totalTables > 0 ? Math.round((totalSessions / totalTables / numDays) * 100) / 100 : 0,
        table_utilization_pct: Math.min(100, Math.round((totalOccupiedHours / availableHours) * 1000) / 10),
        occupancy_duration: {
          avg: formatSecondsToHHMM(overallOccAvg),
          min: formatSecondsToHHMM(s.occ_min),
          max: formatSecondsToHHMM(s.occ_max),
          median: formatSecondsToHHMM(s.occ_median),
        },
      },
      tables,
    };
  }
}

