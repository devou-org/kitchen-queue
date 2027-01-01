import { pool } from '@/lib/db';
import { DateFilter, getRestaurantContext } from '@/modules/ai/services/restaurant-context.service';

export async function getSalesSummary(restaurantId: string, params: DateFilter = {}) {
  const { rest, currentBusinessDate } = await getRestaurantContext(restaurantId);
  const dateFrom = params.date_from || currentBusinessDate;
  const dateTo = params.date_to || currentBusinessDate;

  const res = await pool.query(
    `SELECT 
       COUNT(*)::int as total_orders,
       COUNT(*) FILTER (WHERE is_paid = true AND status != 'CANCELLED')::int as paid_orders,
       COUNT(*) FILTER (WHERE status = 'CANCELLED')::int as cancelled_orders,
       COALESCE(SUM(total_price) FILTER (WHERE status != 'CANCELLED'), 0)::numeric as gross_revenue,
       COALESCE(SUM(total_price) FILTER (WHERE is_paid = true AND status != 'CANCELLED'), 0)::numeric as total_paid_revenue,
       COALESCE(SUM(subtotal) FILTER (WHERE is_paid = true AND status != 'CANCELLED' AND gst_type = 'REGULAR'), 0)::numeric as net_subtotal,
       COALESCE(SUM(gst_amount) FILTER (WHERE is_paid = true AND status != 'CANCELLED' AND gst_type = 'REGULAR'), 0)::numeric as regular_gst,
       COALESCE(SUM(total_price * gst_rate / 100) FILTER (WHERE is_paid = true AND status != 'CANCELLED' AND gst_type = 'COMPOSITION'), 0)::numeric as composition_gst,
       COALESCE(AVG(total_price) FILTER (WHERE is_paid = true AND status != 'CANCELLED'), 0)::numeric as average_order_value
     FROM orders
     WHERE restaurant_id = $1
       AND business_date >= $2::date
       AND business_date <= $3::date`,
    [restaurantId, dateFrom, dateTo]
  );

  const row = res.rows[0];
  const totalOrders = Number(row.total_orders || 0);
  const cancelledOrders = Number(row.cancelled_orders || 0);
  const cancellationRatePercent = totalOrders > 0 ? Math.round((cancelledOrders / totalOrders) * 10000) / 100 : 0;

  let gstCollected = 0;
  if (rest.gst_type === 'REGULAR') {
    gstCollected = Number(row.regular_gst || 0);
  } else if (rest.gst_type === 'COMPOSITION') {
    gstCollected = Number(row.composition_gst || 0);
  }

  const paymentRes = await pool.query(
    `SELECT 
       payment_method,
       payment_split,
       total_price
     FROM orders
     WHERE restaurant_id = $1
       AND business_date >= $2::date
       AND business_date <= $3::date
       AND is_paid = true AND status != 'CANCELLED'`,
    [restaurantId, dateFrom, dateTo]
  );

  const aiPaymentMap: Record<string, { count: number; total_amount: number }> = {
    Cash: { count: 0, total_amount: 0 },
    UPI: { count: 0, total_amount: 0 },
    Card: { count: 0, total_amount: 0 },
  };
  const aiOtherPaymentMap: Record<string, { count: number; total_amount: number }> = {};

  for (const r of paymentRes.rows) {
    const rawMethod = (r.payment_method || '').trim();
    const upperMethod = rawMethod.toUpperCase();
    const amount = Number(r.total_price || 0);

    let split = r.payment_split;
    if (typeof split === 'string') {
      try { split = JSON.parse(split); } catch { split = null; }
    }
    if ((!split || typeof split !== 'object') && upperMethod.startsWith('SPLIT')) {
      const splitObj = { CASH: 0, UPI: 0, CARD: 0 };
      const cashMatch = rawMethod.match(/Cash:\s*₹?([\d.]+)/i);
      if (cashMatch) splitObj.CASH = parseFloat(cashMatch[1]) || 0;
      const upiMatch = rawMethod.match(/UPI:\s*₹?([\d.]+)/i);
      if (upiMatch) splitObj.UPI = parseFloat(upiMatch[1]) || 0;
      const cardMatch = rawMethod.match(/Card:\s*₹?([\d.]+)/i);
      if (cardMatch) splitObj.CARD = parseFloat(cardMatch[1]) || 0;
      if (splitObj.CASH > 0 || splitObj.UPI > 0 || splitObj.CARD > 0) {
        split = splitObj;
      }
    }

    if (split && typeof split === 'object') {
      let allocated = 0;
      if (Number(split.CASH) > 0) {
        aiPaymentMap.Cash.total_amount += Number(split.CASH);
        aiPaymentMap.Cash.count += 1;
        allocated += Number(split.CASH);
      }
      if (Number(split.UPI) > 0) {
        aiPaymentMap.UPI.total_amount += Number(split.UPI);
        aiPaymentMap.UPI.count += 1;
        allocated += Number(split.UPI);
      }
      if (Number(split.CARD) > 0) {
        aiPaymentMap.Card.total_amount += Number(split.CARD);
        aiPaymentMap.Card.count += 1;
        allocated += Number(split.CARD);
      }
      if (allocated === 0 && amount > 0) {
        aiPaymentMap.Cash.total_amount += amount;
        aiPaymentMap.Cash.count += 1;
      }
    } else if (upperMethod === 'CASH') {
      aiPaymentMap.Cash.total_amount += amount;
      aiPaymentMap.Cash.count += 1;
    } else if (upperMethod === 'UPI' || upperMethod.includes('QR')) {
      aiPaymentMap.UPI.total_amount += amount;
      aiPaymentMap.UPI.count += 1;
    } else if (upperMethod === 'CARD') {
      aiPaymentMap.Card.total_amount += amount;
      aiPaymentMap.Card.count += 1;
    } else {
      const key = rawMethod || 'Unknown';
      if (!aiOtherPaymentMap[key]) {
        aiOtherPaymentMap[key] = { count: 0, total_amount: 0 };
      }
      aiOtherPaymentMap[key].total_amount += amount;
      aiOtherPaymentMap[key].count += 1;
    }
  }

  const paymentBreakdown = [
    { method: 'Cash', count: aiPaymentMap.Cash.count, total_amount: Math.round(aiPaymentMap.Cash.total_amount * 100) / 100 },
    { method: 'UPI', count: aiPaymentMap.UPI.count, total_amount: Math.round(aiPaymentMap.UPI.total_amount * 100) / 100 },
    { method: 'Card', count: aiPaymentMap.Card.count, total_amount: Math.round(aiPaymentMap.Card.total_amount * 100) / 100 },
    ...Object.entries(aiOtherPaymentMap).map(([method, data]) => ({
      method,
      count: data.count,
      total_amount: Math.round(data.total_amount * 100) / 100,
    })),
  ]
    .filter((p) => p.count > 0 || p.total_amount > 0)
    .sort((a, b) => b.total_amount - a.total_amount);

  return {
    date_from: dateFrom,
    date_to: dateTo,
    gst_type: rest.gst_type,
    total_orders: totalOrders,
    paid_orders: Number(row.paid_orders || 0),
    cancelled_orders: cancelledOrders,
    cancellation_rate_percent: cancellationRatePercent,
    gross_revenue: Math.round(Number(row.gross_revenue) * 100) / 100,
    paid_revenue: Math.round(Number(row.total_paid_revenue) * 100) / 100,
    net_subtotal: Math.round(Number(row.net_subtotal) * 100) / 100,
    gst_collected: Math.round(gstCollected * 100) / 100,
    average_order_value: Math.round(Number(row.average_order_value) * 100) / 100,
    payment_breakdown: paymentBreakdown,
  };
}

export async function getSalesTrend(
  restaurantId: string,
  params: { period?: 'daily' | 'weekly' | 'monthly'; date_from?: string; date_to?: string } = {}
) {
  const { currentBusinessDate } = await getRestaurantContext(restaurantId);
  const dateTo = params.date_to || currentBusinessDate;
  let dateFrom = params.date_from;
  if (!dateFrom) {
    const d = new Date(dateTo);
    d.setDate(d.getDate() - 30);
    dateFrom = d.toISOString().split('T')[0];
  }

  const res = await pool.query(
    `SELECT 
       business_date::text,
       COUNT(*)::int as total_orders,
       COUNT(*) FILTER (WHERE is_paid = true AND status != 'CANCELLED')::int as paid_orders,
       COUNT(*) FILTER (WHERE status = 'CANCELLED')::int as cancelled_orders,
       COALESCE(SUM(total_price) FILTER (WHERE is_paid = true AND status != 'CANCELLED'), 0)::numeric as total_revenue,
       COALESCE(AVG(total_price) FILTER (WHERE is_paid = true AND status != 'CANCELLED'), 0)::numeric as aov
     FROM orders
     WHERE restaurant_id = $1
       AND business_date >= $2::date
       AND business_date <= $3::date
     GROUP BY business_date
     ORDER BY business_date ASC`,
    [restaurantId, dateFrom, dateTo]
  );

  return {
    period: params.period || 'daily',
    date_from: dateFrom,
    date_to: dateTo,
    data_points: res.rows.map(r => ({
      business_date: r.business_date,
      total_orders: Number(r.total_orders),
      paid_orders: Number(r.paid_orders),
      cancelled_orders: Number(r.cancelled_orders),
      total_revenue: Math.round(Number(r.total_revenue) * 100) / 100,
      aov: Math.round(Number(r.aov) * 100) / 100,
    })),
  };
}

export async function getHourlySales(restaurantId: string, params: DateFilter = {}) {
  const { rest, currentBusinessDate } = await getRestaurantContext(restaurantId);
  const dateFrom = params.date_from || currentBusinessDate;
  const dateTo = params.date_to || currentBusinessDate;
  const tz = (rest?.timezone || '').trim() || 'Asia/Kolkata';

  const res = await pool.query(
    `SELECT 
       EXTRACT(HOUR FROM (created_at AT TIME ZONE $4))::int as hour,
       COUNT(*)::int as order_count,
       COALESCE(SUM(total_price) FILTER (WHERE is_paid = true AND status != 'CANCELLED'), 0)::numeric as revenue
     FROM orders
     WHERE restaurant_id = $1
       AND business_date >= $2::date
       AND business_date <= $3::date
     GROUP BY EXTRACT(HOUR FROM (created_at AT TIME ZONE $4))
     ORDER BY hour ASC`,
    [restaurantId, dateFrom, dateTo, tz]
  );

  return {
    date_from: dateFrom,
    date_to: dateTo,
    hourly_breakdown: res.rows.map(r => ({
      hour_24h: r.hour,
      hour_label: `${r.hour}:00 - ${r.hour + 1}:00`,
      order_count: Number(r.order_count),
      revenue: Math.round(Number(r.revenue) * 100) / 100,
    })),
  };
}

export async function getTopProducts(restaurantId: string, params: DateFilter & { limit?: number } = {}) {
  const { currentBusinessDate } = await getRestaurantContext(restaurantId);
  const dateFrom = params.date_from || currentBusinessDate;
  const dateTo = params.date_to || currentBusinessDate;
  const limit = Math.min(params.limit || 10, 50);

  const res = await pool.query(
    `SELECT 
       p.id as product_id,
       p.name as product_name,
       p.category,
       p.price::numeric,
       SUM(oi.quantity)::int as total_quantity_sold,
       SUM(oi.quantity * oi.price_at_purchase)::numeric as total_revenue
     FROM order_items oi
     JOIN products p ON p.id = oi.product_id
     JOIN orders o ON o.id = oi.order_id
     WHERE o.restaurant_id = $1
       AND o.business_date >= $2::date
       AND o.business_date <= $3::date
       AND o.is_paid = true AND o.status != 'CANCELLED'
     GROUP BY p.id, p.name, p.category, p.price
     ORDER BY total_quantity_sold DESC, total_revenue DESC
     LIMIT $4`,
    [restaurantId, dateFrom, dateTo, limit]
  );

  return {
    date_from: dateFrom,
    date_to: dateTo,
    limit,
    top_products: res.rows.map(r => ({
      product_name: r.product_name,
      category: r.category,
      unit_price: Number(r.price),
      total_quantity_sold: Number(r.total_quantity_sold),
      total_revenue: Math.round(Number(r.total_revenue) * 100) / 100,
    })),
  };
}

/**
 * Returns ALL matching sold products with NO row limit.
 * Optionally filters by product name substring (`search`) and/or `category`.
 * Defaults to paid non-cancelled orders; when `include_unpaid` is true, also counts
 * unpaid non-cancelled orders and includes `paid_quantity` / `unpaid_quantity` breakdown.
 */
export async function getProductSales(
  restaurantId: string,
  params: DateFilter & { search?: string; category?: string; include_unpaid?: boolean } = {}
) {
  const { currentBusinessDate } = await getRestaurantContext(restaurantId);
  const dateFrom = params.date_from || currentBusinessDate;
  const dateTo = params.date_to || currentBusinessDate;
  const includeUnpaid = Boolean(params.include_unpaid);
  const search = params.search?.trim() || '';
  const category = params.category?.trim() || '';

  const values: (string | number | boolean)[] = [restaurantId, dateFrom, dateTo];
  const conditions = [
    'o.restaurant_id = $1',
    'o.business_date >= $2::date',
    'o.business_date <= $3::date',
    "o.status != 'CANCELLED'",
    "COALESCE(oi.status, 'PENDING') != 'CANCELLED'",
  ];

  if (!includeUnpaid) {
    conditions.push('o.is_paid = true');
  }

  if (search) {
    values.push(`%${search}%`);
    conditions.push(`p.name ILIKE $${values.length}`);
  }

  if (category) {
    values.push(category);
    conditions.push(`LOWER(COALESCE(p.category, 'General')) = LOWER($${values.length})`);
  }

  const res = await pool.query(
    `SELECT
       p.id AS product_id,
       p.name AS product_name,
       COALESCE(p.category, 'General') AS category,
       p.price::numeric AS unit_price,
       SUM(oi.quantity)::int AS total_quantity_sold,
       SUM(oi.quantity) FILTER (WHERE o.is_paid = true)::int AS paid_quantity,
       SUM(oi.quantity) FILTER (WHERE COALESCE(o.is_paid, false) = false)::int AS unpaid_quantity,
       SUM(oi.quantity * oi.price_at_purchase)::numeric AS total_revenue
     FROM order_items oi
     JOIN products p ON p.id = oi.product_id
     JOIN orders o ON o.id = oi.order_id
     WHERE ${conditions.join(' AND ')}
     GROUP BY p.id, p.name, p.category, p.price
     ORDER BY total_quantity_sold DESC, total_revenue DESC, p.name ASC`,
    values
  );

  const products = res.rows.map((r) => ({
    product_name: r.product_name,
    category: r.category,
    unit_price: Number(r.unit_price || 0),
    total_quantity_sold: Number(r.total_quantity_sold || 0),
    ...(includeUnpaid
      ? {
          paid_quantity: Number(r.paid_quantity || 0),
          unpaid_quantity: Number(r.unpaid_quantity || 0),
        }
      : {}),
    total_revenue: Math.round(Number(r.total_revenue || 0) * 100) / 100,
  }));

  const totalQuantity = products.reduce((sum, p) => sum + p.total_quantity_sold, 0);
  const totalRevenue = Math.round(products.reduce((sum, p) => sum + p.total_revenue, 0) * 100) / 100;

  return {
    date_from: dateFrom,
    date_to: dateTo,
    search: search || null,
    category: category || null,
    include_unpaid: includeUnpaid,
    product_count: products.length,
    total_quantity_sold: totalQuantity,
    total_revenue: totalRevenue,
    products,
  };
}

export async function getBottomProducts(restaurantId: string, params: DateFilter & { limit?: number } = {}) {
  const { currentBusinessDate } = await getRestaurantContext(restaurantId);
  const dateFrom = params.date_from || currentBusinessDate;
  const dateTo = params.date_to || currentBusinessDate;
  const limit = Math.min(params.limit || 10, 50);

  const res = await pool.query(
    `SELECT 
       p.id as product_id,
       p.name as product_name,
       p.category,
       p.price::numeric,
       COALESCE(SUM(oi.quantity), 0)::int as total_quantity_sold,
       COALESCE(SUM(oi.quantity * oi.price_at_purchase), 0)::numeric as total_revenue
     FROM products p
     LEFT JOIN order_items oi ON oi.product_id = p.id
     LEFT JOIN orders o ON o.id = oi.order_id 
       AND o.restaurant_id = $1 
       AND o.business_date >= $2::date 
       AND o.business_date <= $3::date
       AND o.is_paid = true AND o.status != 'CANCELLED'
     WHERE p.restaurant_id = $1
       AND p.is_active = true
     GROUP BY p.id, p.name, p.category, p.price
     ORDER BY total_quantity_sold ASC, total_revenue ASC
     LIMIT $4`,
    [restaurantId, dateFrom, dateTo, limit]
  );

  return {
    date_from: dateFrom,
    date_to: dateTo,
    limit,
    bottom_products: res.rows.map(r => ({
      product_name: r.product_name,
      category: r.category,
      unit_price: Number(r.price),
      total_quantity_sold: Number(r.total_quantity_sold),
      total_revenue: Math.round(Number(r.total_revenue) * 100) / 100,
    })),
  };
}

export async function getCategoryPerformance(restaurantId: string, params: DateFilter = {}) {
  const { currentBusinessDate } = await getRestaurantContext(restaurantId);
  const dateFrom = params.date_from || currentBusinessDate;
  const dateTo = params.date_to || currentBusinessDate;

  const res = await pool.query(
    `SELECT 
       COALESCE(p.category, 'Uncategorized') as category,
       COUNT(DISTINCT p.id)::int as total_items_in_category,
       SUM(oi.quantity)::int as total_items_sold,
       SUM(oi.quantity * oi.price_at_purchase)::numeric as category_revenue
     FROM order_items oi
     JOIN products p ON p.id = oi.product_id
     JOIN orders o ON o.id = oi.order_id
     WHERE o.restaurant_id = $1
       AND o.business_date >= $2::date
       AND o.business_date <= $3::date
       AND o.is_paid = true AND o.status != 'CANCELLED'
     GROUP BY p.category
     ORDER BY category_revenue DESC`,
    [restaurantId, dateFrom, dateTo]
  );

  return {
    date_from: dateFrom,
    date_to: dateTo,
    categories: res.rows.map(r => ({
      category: r.category,
      total_items_in_category: Number(r.total_items_in_category),
      total_items_sold: Number(r.total_items_sold),
      category_revenue: Math.round(Number(r.category_revenue) * 100) / 100,
    })),
  };
}

export async function getAverageOrderValue(restaurantId: string, params: DateFilter = {}) {
  const summary = await getSalesSummary(restaurantId, params);
  return {
    date_from: summary.date_from,
    date_to: summary.date_to,
    paid_orders: summary.paid_orders,
    paid_revenue: summary.paid_revenue,
    average_order_value: summary.average_order_value,
  };
}

export async function getCancellationRate(restaurantId: string, params: DateFilter = {}) {
  const { currentBusinessDate } = await getRestaurantContext(restaurantId);
  const dateFrom = params.date_from || currentBusinessDate;
  const dateTo = params.date_to || currentBusinessDate;

  const res = await pool.query(
    `SELECT 
       COUNT(*)::int as total_orders,
       COUNT(*) FILTER (WHERE status = 'CANCELLED')::int as cancelled_orders,
       COALESCE(SUM(total_price) FILTER (WHERE status = 'CANCELLED'), 0)::numeric as lost_revenue
     FROM orders
     WHERE restaurant_id = $1
       AND business_date >= $2::date
       AND business_date <= $3::date`,
    [restaurantId, dateFrom, dateTo]
  );

  const row = res.rows[0];
  const totalOrders = Number(row.total_orders || 0);
  const cancelledOrders = Number(row.cancelled_orders || 0);
  const cancellationRatePercent = totalOrders > 0 ? Math.round((cancelledOrders / totalOrders) * 10000) / 100 : 0;

  return {
    date_from: dateFrom,
    date_to: dateTo,
    total_orders: totalOrders,
    cancelled_orders: cancelledOrders,
    cancellation_rate_percent: cancellationRatePercent,
    lost_revenue: Math.round(Number(row.lost_revenue) * 100) / 100,
  };
}

export async function comparePeriods(
  restaurantId: string,
  params: { period1_from: string; period1_to: string; period2_from: string; period2_to: string }
) {
  const p1 = await getSalesSummary(restaurantId, { date_from: params.period1_from, date_to: params.period1_to });
  const p2 = await getSalesSummary(restaurantId, { date_from: params.period2_from, date_to: params.period2_to });

  const calculateChange = (val1: number, val2: number) => {
    if (val2 === 0) return val1 > 0 ? 100 : 0;
    return Math.round(((val1 - val2) / val2) * 10000) / 100;
  };

  return {
    period_1: {
      date_from: params.period1_from,
      date_to: params.period1_to,
      revenue: p1.paid_revenue,
      orders: p1.paid_orders,
      aov: p1.average_order_value,
      cancellations: p1.cancelled_orders,
    },
    period_2: {
      date_from: params.period2_from,
      date_to: params.period2_to,
      revenue: p2.paid_revenue,
      orders: p2.paid_orders,
      aov: p2.average_order_value,
      cancellations: p2.cancelled_orders,
    },
    comparison_percentage_change: {
      revenue_change_percent: calculateChange(p1.paid_revenue, p2.paid_revenue),
      orders_change_percent: calculateChange(p1.paid_orders, p2.paid_orders),
      aov_change_percent: calculateChange(p1.average_order_value, p2.average_order_value),
    },
  };
}

