import { Pool } from 'pg';

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

export interface CreateOrderParams {
  restaurantId: string;
  userId?: string;
  queueId?: string;
  totalPrice: number;
  isPaid?: boolean;
  tableNumber?: string;
  notes?: string;
  items: { productId: string; quantity: number; priceAtPurchase: number }[];
}

export class OrdersService {
  /**
   * Creates a new order linked to a user and optionally a queue.
   */
  static async createOrder(params: CreateOrderParams) {
    const { restaurantId, userId, queueId, totalPrice, isPaid = false, tableNumber, notes, items } = params;

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      // 1. Lock the restaurant row and calculate current business date
      const configRes = await client.query(`
        SELECT DATE((CURRENT_TIMESTAMP AT TIME ZONE timezone) - rollover_time::interval) as current_business_date
        FROM restaurants 
        WHERE id = $1 FOR UPDATE
      `, [restaurantId]);
      
      const currentBusinessDate = configRes.rows[0].current_business_date;

      const ticketRes = await client.query(`
        SELECT COALESCE(MAX(ticket_number), 0) + 1 AS next_ticket 
        FROM orders 
        WHERE restaurant_id = $1 AND business_date = $2
      `, [restaurantId, currentBusinessDate]);
      
      const ticketNumber = ticketRes.rows[0].next_ticket;

      // 2. Insert into orders table
      const orderRes = await client.query(`
        INSERT INTO orders (
          restaurant_id, user_id, queue_id, ticket_number, 
          total_price, is_paid, table_number, notes, status, business_date
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'PENDING', $9)
        RETURNING *
      `, [
        restaurantId, userId || null, queueId || null, ticketNumber, 
        totalPrice, isPaid, tableNumber, notes, currentBusinessDate
      ]);

      const orderId = orderRes.rows[0].id;

      // 3. Insert order items
      for (const item of items) {
        await client.query(`
          INSERT INTO order_items (order_id, product_id, quantity, price_at_purchase, status, counter)
          SELECT $1, $2, $3, $4, 'PENDING', COALESCE(NULLIF(p.counter, ''), 'Kitchen')
          FROM products p WHERE p.id = $2
        `, [orderId, item.productId, item.quantity, item.priceAtPurchase]);
      }

      await client.query('COMMIT');
      
      const newOrder = orderRes.rows[0];
      import('../notifications/pusher.service').then(m => {
        m.PusherService.emitToRestaurant(restaurantId, 'ORDERS', 'order_created', { order: newOrder });
        m.PusherService.emitToRestaurant(restaurantId, 'KITCHEN', 'new_ticket', { order: newOrder });
      });

      return newOrder;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Fetches an order along with queue and user details
   */
  static async getOrderDetails(orderId: string, restaurantId: string) {
    const res = await pool.query(`
      SELECT 
        o.*,
        u.name AS user_name, u.phone AS user_phone,
        q.token_number, q.party_size,
        qs.possible_queue_status
      FROM orders o
      LEFT JOIN users u ON o.user_id = u.id
      LEFT JOIN queues q ON o.queue_id = q.id
      LEFT JOIN queue_status qs ON q.queue_status_id = qs.id
      WHERE o.id = $1 AND o.restaurant_id = $2
    `, [orderId, restaurantId]);

    return res.rows[0] || null;
  }

  /**
   * Lists orders for a restaurant filtered by status and/or business date.
   */
  static async listOrders(
    restaurantId: string,
    params: {
      status?: string;
      order_type?: string;
      order_source?: string;
      staff_name?: string;
      date_from?: string;
      date_to?: string;
      customer_name?: string;
      phone?: string;
      limit?: number;
    } = {}
  ) {
    const values: (string | number)[] = [restaurantId];
    const conditions = ['o.restaurant_id = $1'];

    if (params.status) {
      values.push(params.status.trim().toUpperCase());
      conditions.push(`o.status = $${values.length}`);
    }
    if (params.order_type?.trim()) {
      values.push(params.order_type.trim().toUpperCase());
      conditions.push(`UPPER(COALESCE(o.order_type, 'DINE_IN')) = $${values.length}`);
    }
    if (params.order_source?.trim()) {
      values.push(params.order_source.trim().toUpperCase());
      conditions.push(`COALESCE(o.order_source, CASE WHEN o.staff_id IS NOT NULL THEN 'POS' ELSE NULL END) = $${values.length}`);
    }
    if (params.staff_name?.trim()) {
      values.push(`%${params.staff_name.trim()}%`);
      conditions.push(`s.name ILIKE $${values.length}`);
    }
    if (params.date_from) {
      values.push(params.date_from);
      conditions.push(`o.business_date >= $${values.length}::date`);
    }
    if (params.date_to) {
      values.push(params.date_to);
      conditions.push(`o.business_date <= $${values.length}::date`);
    }
    if (params.customer_name?.trim()) {
      values.push(`%${params.customer_name.trim()}%`);
      conditions.push(`o.customer_name ILIKE $${values.length}`);
    }
    if (params.phone?.trim()) {
      const digits = params.phone.replace(/\D/g, '');
      if (digits) {
        values.push(`%${digits}%`);
        conditions.push(`REGEXP_REPLACE(COALESCE(o.phone, ''), '\\D', '', 'g') LIKE $${values.length}`);
      } else {
        values.push(`%${params.phone.trim()}%`);
        conditions.push(`o.phone ILIKE $${values.length}`);
      }
    }

    const limit = Math.min(Math.max(1, Number(params.limit) || 25), 100);
    values.push(limit);

    const res = await pool.query(
      `SELECT o.id, o.ticket_number, o.customer_name, o.phone, o.table_number, o.order_type,
              COALESCE(o.order_source, CASE WHEN o.staff_id IS NOT NULL THEN 'POS' ELSE NULL END) AS order_source,
              o.staff_id, s.name AS staff_name,
              o.status, o.total_price::numeric, o.is_paid, o.payment_method, o.business_date::text, o.created_at
       FROM orders o
       LEFT JOIN staffs s ON s.id = o.staff_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY o.created_at DESC
       LIMIT $${values.length}`,
      values
    );

    return res.rows.map((r) => ({
      id: r.id,
      ticket_number: Number(r.ticket_number),
      customer_name: r.customer_name,
      phone: r.phone || null,
      table_number: r.table_number,
      order_type: r.order_type,
      order_source: r.order_source || null,
      staff_id: r.staff_id || null,
      staff_name: r.staff_name || null,
      status: r.status,
      total_price: Number(r.total_price || 0),
      is_paid: Boolean(r.is_paid),
      payment_method: r.payment_method,
      business_date: r.business_date,
      created_at: r.created_at,
    }));
  }

  /**
   * Looks up a single order's status by UUID or ticket number.
   */
  static async getOrderStatus(restaurantId: string, orderIdOrTicket: string) {
    const trimmed = String(orderIdOrTicket || '').replace(/^#/, '').trim();
    if (!trimmed) throw new Error('Order ID or ticket number is required.');

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed);
    const res = isUuid
      ? await pool.query(
          `SELECT id, ticket_number, customer_name, table_number, order_type, status,
                  total_price::numeric, is_paid, payment_method, business_date::text, created_at
           FROM orders WHERE id = $1 AND restaurant_id = $2 LIMIT 1`,
          [trimmed, restaurantId]
        )
      : await pool.query(
          `SELECT id, ticket_number, customer_name, table_number, order_type, status,
                  total_price::numeric, is_paid, payment_method, business_date::text, created_at
           FROM orders WHERE restaurant_id = $1 AND ticket_number = $2
           ORDER BY created_at DESC LIMIT 1`,
          [restaurantId, Number(trimmed) || 0]
        );

    if (res.rows.length === 0) return null;
    const r = res.rows[0];
    return {
      id: r.id,
      ticket_number: Number(r.ticket_number),
      customer_name: r.customer_name,
      table_number: r.table_number,
      order_type: r.order_type,
      status: r.status,
      total_price: Number(r.total_price || 0),
      is_paid: Boolean(r.is_paid),
      payment_method: r.payment_method,
      business_date: r.business_date,
      created_at: r.created_at,
    };
  }

  /**
   * Looks up full order details including all line items, variants, customizations,
   * notes, totals, and timestamps by UUID or ticket number.
   */
  static async getOrderDetailsWithItems(restaurantId: string, orderIdOrTicket: string) {
    const trimmed = String(orderIdOrTicket || '').replace(/^#/, '').trim();
    if (!trimmed) throw new Error('Order ID or ticket number is required.');

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed);
    const res = isUuid
      ? await pool.query(
          `SELECT o.id, o.ticket_number, o.customer_name, o.phone, o.table_number, o.order_type,
                  COALESCE(o.order_source, CASE WHEN o.staff_id IS NOT NULL THEN 'POS' ELSE NULL END) AS order_source,
                  o.staff_id, s.name AS staff_name,
                  o.status, o.subtotal::numeric, o.discount_amount::numeric, o.total_price::numeric,
                  o.is_paid, o.payment_method, o.business_date::text,
                  o.created_at, o.pending_at, o.preparing_at, o.ready_at, o.served_at, o.closed_at
           FROM orders o
           LEFT JOIN staffs s ON s.id = o.staff_id
           WHERE o.id = $1 AND o.restaurant_id = $2
           LIMIT 1`,
          [trimmed, restaurantId]
        )
      : await pool.query(
          `SELECT o.id, o.ticket_number, o.customer_name, o.phone, o.table_number, o.order_type,
                  COALESCE(o.order_source, CASE WHEN o.staff_id IS NOT NULL THEN 'POS' ELSE NULL END) AS order_source,
                  o.staff_id, s.name AS staff_name,
                  o.status, o.subtotal::numeric, o.discount_amount::numeric, o.total_price::numeric,
                  o.is_paid, o.payment_method, o.business_date::text,
                  o.created_at, o.pending_at, o.preparing_at, o.ready_at, o.served_at, o.closed_at
           FROM orders o
           LEFT JOIN staffs s ON s.id = o.staff_id
           WHERE o.restaurant_id = $1 AND o.ticket_number = $2
           ORDER BY o.created_at DESC
           LIMIT 1`,
          [restaurantId, Number(trimmed) || 0]
        );

    if (res.rows.length === 0) return null;
    const o = res.rows[0];

    const itemsRes = await pool.query(
      `SELECT
         oi.id,
         oi.product_id,
         COALESCE(p.name, 'Unknown Item') AS product_name,
         COALESCE(p.category, 'General') AS category,
         oi.quantity,
         oi.price_at_purchase::numeric AS price_at_purchase,
         COALESCE(oi.status, 'PENDING') AS status,
         COALESCE(NULLIF(oi.counter, ''), p.counter, 'Kitchen') AS counter,
         oi.notes,
         oi.selected_variant,
         oi.selected_customizations,
         oi.customization_summary,
         oi.prepared_at,
         oi.ready_at,
         oi.served_at
       FROM order_items oi
       LEFT JOIN products p ON p.id = oi.product_id
       WHERE oi.order_id = $1
       ORDER BY oi.id ASC`,
      [o.id]
    );

    const items = itemsRes.rows.map((item) => {
      const qty = Number(item.quantity || 0);
      const unitPrice = Number(item.price_at_purchase || 0);
      return {
        id: item.id,
        product_id: item.product_id,
        product_name: item.product_name,
        category: item.category,
        quantity: qty,
        price_at_purchase: unitPrice,
        line_total: Math.round(qty * unitPrice * 100) / 100,
        status: item.status,
        counter: item.counter,
        notes: item.notes || null,
        selected_variant: item.selected_variant || null,
        selected_customizations: item.selected_customizations || null,
        customization_summary: item.customization_summary || null,
        prepared_at: item.prepared_at || null,
        ready_at: item.ready_at || null,
        served_at: item.served_at || null,
      };
    });

    return {
      id: o.id,
      ticket_number: Number(o.ticket_number),
      customer_name: o.customer_name,
      phone: o.phone || null,
      table_number: o.table_number,
      order_type: o.order_type,
      order_source: o.order_source || null,
      staff_id: o.staff_id || null,
      staff_name: o.staff_name || null,
      status: o.status,
      subtotal: o.subtotal !== null && o.subtotal !== undefined ? Number(o.subtotal) : null,
      discount_amount: Number(o.discount_amount || 0),
      total_price: Number(o.total_price || 0),
      is_paid: Boolean(o.is_paid),
      payment_method: o.payment_method,
      business_date: o.business_date,
      created_at: o.created_at,
      pending_at: o.pending_at || null,
      preparing_at: o.preparing_at || null,
      ready_at: o.ready_at || null,
      served_at: o.served_at || null,
      closed_at: o.closed_at || null,
      items_count: items.length,
      items,
    };
  }
}
