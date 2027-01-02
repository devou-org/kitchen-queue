import { NextRequest, NextResponse } from 'next/server';
import sql, { getOrderById, completeOrderAndBill, updateOrderDetails, getRestaurantBySlug } from '@/lib/db';
import { Order, OrderItem } from '@/types';
import { verifyToken, requireAdmin, getAuthContext } from '@/lib/auth';
import { pusherServer } from '@/lib/pusher';
import { validatePhone } from '@/lib/validators';
import { autoQueueAndBroadcastKot } from '@/lib/kot-auto-print';
import { withObservability } from '@/lib/observability';

const CUSTOMER_ADDABLE_STATUSES = ['PENDING', 'PREPARING', 'READY', 'SERVED'];

async function _GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const slug = request.headers.get('x-restaurant-slug') || 'demo';
    const restaurant = await getRestaurantBySlug(slug);
    
    if (!restaurant) {
       return NextResponse.json({ success: false, error: 'Restaurant not found' }, { status: 404 });
    }

    const { admin, customer } = await getAuthContext(request);
    if (!admin && !customer) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    if (admin && admin.isStaff && admin.restaurantId !== restaurant.id) {
      return NextResponse.json({ success: false, error: 'Forbidden: Wrong restaurant' }, { status: 403 });
    }

    const { id } = await params;
    let order = null;
    
    // Check if ID is a numeric ticket number or a UUID
    if (/^\d+$/.test(id)) {
      const { getOrderByTicket } = await import('@/lib/db');
      order = await getOrderByTicket(restaurant.id, parseInt(id, 10));
    } else {
      order = await getOrderById(restaurant.id, id);
    }
    
    if (!order) return NextResponse.json({ success: false, error: 'Order not found' }, { status: 404 });

    if (!admin) {
      const normCust = customer?.phone?.replace(/\D/g, '').slice(-10);
      const normOrder = order.phone?.replace(/\D/g, '').slice(-10);
      if (!normCust || !normOrder || normCust !== normOrder) {
        return NextResponse.json({ success: false, error: 'Access denied' }, { status: 403 });
      }
    }

    return NextResponse.json({ success: true, data: order });
  } catch (error) {
    return NextResponse.json({ success: false, error: 'Failed to fetch order' }, { status: 500 });
  }
}

async function _PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const slug = request.headers.get('x-restaurant-slug') || 'demo';
    const restaurant = await getRestaurantBySlug(slug);
    
    if (!restaurant) {
       return NextResponse.json({ success: false, error: 'Restaurant not found' }, { status: 404 });
    }

    const { id } = await params;
    const body = await request.json();
    const { status, is_paid, table_number, customer_name, phone, notes, party_size, items, payment_method, payment_split, order_type } = body;

    const existing = await getOrderById(restaurant.id, id);
    if (!existing) return NextResponse.json({ success: false, error: 'Order not found' }, { status: 404 });

    // ── AUTH: check who is calling ──────────────────────────────
    const { admin, customer } = await getAuthContext(request);

    if (!admin && !customer) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    if (admin && admin.isStaff && admin.restaurantId !== restaurant.id) {
      return NextResponse.json({ success: false, error: 'Forbidden: Wrong restaurant' }, { status: 403 });
    }

    // Customer may ONLY update items, and only when order is PENDING/PREPARING
    if (!admin && customer) {
      // 🛡️ CHECK SERVICE STATUS FOR CUSTOMERS
      const settings = await sql`SELECT is_service_active, service_message FROM restaurants WHERE id = ${restaurant.id} LIMIT 1` as {is_service_active: boolean, service_message: string}[];
      if (settings[0] && !settings[0].is_service_active) {
        return NextResponse.json({
          success: false,
          error: settings[0].service_message || 'Service is not started'
        }, { status: 403 });
      }

      // Customers can only touch `items`
      if (status || typeof is_paid !== 'undefined' || table_number || customer_name || phone || notes !== undefined || party_size) {
        return NextResponse.json({ success: false, error: 'Customers can only add items to an order' }, { status: 403 });
      }
      if (!Array.isArray(items)) {
        return NextResponse.json({ success: false, error: 'No items provided' }, { status: 400 });
      }
      
      // 🛡️ SECURITY FIX: Enforce that customers CANNOT remove items or decrease quantities.
      const existingQtyMap = new Map<string, number>();
      for (const item of (existing.items || [])) {
        existingQtyMap.set(item.product_id, (existingQtyMap.get(item.product_id) || 0) + Number(item.quantity));
      }
      const newQtyMap = new Map<string, number>();
      for (const item of items) {
        newQtyMap.set(item.product_id, (newQtyMap.get(item.product_id) || 0) + Number(item.quantity || 0));
      }
      for (const [productId, oldQty] of existingQtyMap.entries()) {
        const newQty = newQtyMap.get(productId) || 0;
        if (newQty < oldQty) {
          return NextResponse.json({ 
            success: false, 
            error: 'Customers cannot remove items or decrease quantities once an order is placed.' 
          }, { status: 403 });
        }
      }
      if (!CUSTOMER_ADDABLE_STATUSES.includes(existing.status)) {
        return NextResponse.json({
          success: false,
          error: `Cannot add items to an order in ${existing.status} state`,
        }, { status: 400 });
      }

      // 🛡️ DATE CHECK: Customers can only add to orders created TODAY (Local Time)
      const now = new Date();
      const localTimezone = 'Asia/Kolkata';
      const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: localTimezone }).format(now);
      const orderDateStr = new Intl.DateTimeFormat('en-CA', { timeZone: localTimezone }).format(new Date(existing.created_at));

      if (orderDateStr !== todayStr) {
        return NextResponse.json({ 
          success: false, 
          error: 'This order is from a previous day and cannot be updated. Please place a new order.' 
        }, { status: 400 });
      }

      // Verify the order belongs to this customer (by phone)
      if (customer.phone) {
        const normCust = customer.phone.replace(/\D/g, '').slice(-10);
        const normOrder = existing.phone?.replace(/\D/g, '').slice(-10);
        if (!normCust || !normOrder || normCust !== normOrder) {
          return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
        }
      }
    }

    let order = existing;

    const shouldUpdateDetails =
      typeof customer_name === 'string'
      || typeof phone === 'string'
      || typeof notes === 'string'
      || notes === null
      || typeof party_size === 'number'
      || typeof order_type === 'string'
      || table_number !== undefined
      || Array.isArray(items);

    let addedItemsList: { product_name: string; quantity: number }[] = [];
    let itemsUpdated = false;

    if (shouldUpdateDetails) {
      const payload: {
        customer_name?: string;
        phone?: string;
        notes?: string | null;
        party_size?: number;
        table_number?: string | null;
        order_type?: string;
        items?: { product_id: string; quantity: number }[];
      } = {};

      if (typeof order_type === 'string' && ['DINE_IN', 'TAKEAWAY', 'DELIVERY'].includes(order_type.toUpperCase())) {
        payload.order_type = order_type.toUpperCase();
      }

      if (table_number !== undefined) {
        const effectiveType = payload.order_type || existing.order_type;
        if (effectiveType === 'TAKEAWAY' || effectiveType === 'DELIVERY') {
          payload.table_number = null;
        } else {
          payload.table_number = table_number ? String(table_number).trim() : null;
        }
      } else if (payload.order_type === 'TAKEAWAY' || payload.order_type === 'DELIVERY') {
        payload.table_number = null;
      }

      if (typeof customer_name === 'string') {
        const nextName = customer_name.trim();
        if (!nextName) {
          return NextResponse.json({ success: false, error: 'Customer name cannot be empty' }, { status: 400 });
        }
        payload.customer_name = nextName;
      }

      if (typeof phone === 'string') {
        const phoneValidation = validatePhone(phone);
        if (!phoneValidation.valid) {
          return NextResponse.json({ success: false, error: phoneValidation.message || 'Invalid phone number' }, { status: 400 });
        }
        payload.phone = phone.trim();
      }

      if (typeof notes === 'string' || notes === null) {
        payload.notes = notes;
      }

      if (typeof party_size === 'number') {
        if (!Number.isInteger(party_size) || party_size <= 0) {
          return NextResponse.json({ success: false, error: 'Party size must be a positive whole number' }, { status: 400 });
        }
        payload.party_size = party_size;
      }

      if (Array.isArray(items)) {
        payload.items = items;
      }

      order = await updateOrderDetails(restaurant.id, id, payload);
      itemsUpdated = Array.isArray(payload.items);

      // 🔔 BROADCAST DETAILS UPDATE (With added items specific info)
      try {
        if (Array.isArray(items)) {
          const oldItemsMap = new Map((existing.items as OrderItem[] || []).map((i: OrderItem) => [i.product_id, i.quantity]));
          const productIdsToFetch = new Set<string>();
          
          const deltas: { product_id: string; quantity: number }[] = [];
          for (const item of items) {
            const oldQty = oldItemsMap.get(item.product_id) || 0;
            if (item.quantity > oldQty) {
              deltas.push({ product_id: item.product_id, quantity: item.quantity - oldQty });
              productIdsToFetch.add(item.product_id);
            }
          }

          if (deltas.length > 0) {
            const products = await sql`SELECT id, name, counter FROM products WHERE id = ANY(${Array.from(productIdsToFetch)})` as {id: string, name: string, counter?: string}[];
            const prodMap = new Map<string, {id: string, name: string, counter?: string}>((products || []).map(p => [p.id, p]));
            
            const kotAddOnItems = deltas.map(d => {
              const p = prodMap.get(d.product_id);
              return {
                product_name: (p?.name || 'Unknown Item') as string,
                counter: (p?.counter && p.counter.trim()) ? p.counter.trim() : 'Kitchen',
                quantity: d.quantity,
              };
            });

            addedItemsList = kotAddOnItems.map(d => ({
              product_name: d.product_name,
              quantity: d.quantity,
            }));

            // 🖨️ AUTO-PRINT RUNNING KOT: If and only if items were added to an already active/preparing order and mode is KOT
            const isKotMode = ((restaurant as any).kitchen_mode || 'KOT').toUpperCase() !== 'KDS';
            if (existing.status !== 'PENDING' && kotAddOnItems.length > 0 && isKotMode) {
              try {
                await autoQueueAndBroadcastKot(restaurant.id, id, {
                  isAddOn: true,
                  overrideItems: kotAddOnItems,
                });
                console.log(`🖨️ Auto-printed running KOT for ${kotAddOnItems.length} added items on Order #${existing.ticket_number}`);
              } catch (kotErr) {
                console.error('❌ Automatic running KOT print error:', kotErr);
              }
            }
          }
        }

        // Only broadcast here if there is NO subsequent status/payment update in this same request
        const willUpdateStatusOrPayment = Boolean(status || typeof is_paid === 'boolean' || payment_method || payment_split !== undefined || (!shouldUpdateDetails && table_number !== undefined));
        if (!willUpdateStatusOrPayment) {
          await pusherServer.trigger(`queue-channel-${restaurant.id}`, 'order_update', {
            type: 'order_update',
            items_updated: itemsUpdated,
            added_items: addedItemsList.length > 0 ? addedItemsList : undefined,
            restaurant_id: restaurant.id,
            order_id: id,
            ticket_number: existing.ticket_number,
            new_status: order.status,
            order_type: order.order_type,
            table_number: order.table_number,
            is_paid: order.is_paid,
            items: order.items,
            timestamp: new Date().toISOString(),
          });
        }
      } catch (pushErr) {
        console.error('❌ Pusher trigger failed (order details update):', pushErr);
      }
    }

    // ✅ UPDATE STATUS, TABLE NUMBER & PAYMENT STATUS ATOMICALLY
    const shouldUpdateStatusOrPayment = Boolean(status || typeof is_paid === 'boolean' || payment_method || payment_split !== undefined || (!shouldUpdateDetails && table_number !== undefined));
    if (shouldUpdateStatusOrPayment) {
      if (status && status !== existing.status) {
        if (status === 'PAID') {
          return NextResponse.json({
            success: false,
            error: "Order status 'PAID' has been replaced by 'CLOSED'. Use status 'CLOSED' with payment fields instead.",
          }, { status: 400 });
        }

        // Fetch queue statuses for the restaurant to validate the new status
        const allowedStatusesRes = await sql`SELECT possible_queue_status FROM queue_status WHERE restaurant_id = ${restaurant.id}` as {possible_queue_status: string}[];
        const allowedStatuses = allowedStatusesRes.map(s => s.possible_queue_status).filter(s => s !== 'PAID');
        
        // Also allow base order statuses for backwards compatibility
        const baseOrderStatuses = ['PENDING', 'PREPARING', 'READY', 'SERVED', 'CLOSED', 'CANCELLED', 'EXPIRED'];
        const validStatuses = [...new Set([...allowedStatuses, ...baseOrderStatuses])];
        
        if (!validStatuses.includes(status)) {
          return NextResponse.json({
            success: false,
            error: `Invalid status: ${status}.`,
          }, { status: 400 });
        }
      }

      // ✅ STOCK RESTORATION: If transitioning TO 'CANCELLED' or 'EXPIRED'
      if ((status === 'CANCELLED' || status === 'EXPIRED') && existing.status !== 'CANCELLED' && existing.status !== 'EXPIRED') {
        try {
          const { restoreOrderStock } = await import('@/lib/db');
          await restoreOrderStock(id);
          console.log(`📦 Restored stock for Cancelled Order #${existing.ticket_number}`);
        } catch (stockErr) {
          console.error("❌ Failed to restore stock during cancellation:", stockErr);
        }
      }

      // Update order and trigger billing atomically inside db transaction
      const effectiveIsPaid = (status === 'CANCELLED' || status === 'EXPIRED') ? false : is_paid;
      order = await completeOrderAndBill(restaurant.id, id, status, effectiveIsPaid, table_number, payment_method, payment_split);

      console.log(`✅ Order Updated: Order #${existing.ticket_number} → Status: ${order.status}, Table: ${order.table_number}, Paid: ${order.is_paid}`);

      // 🖨️ AUTO-PRINT KOT PER COUNTER when transitioning to PREPARING (only in KOT mode)
      const isKotMode = ((restaurant as any).kitchen_mode || 'KOT').toUpperCase() !== 'KDS';
      if (status === 'PREPARING' && existing.status !== 'PREPARING' && isKotMode) {
        try {
          await autoQueueAndBroadcastKot(restaurant.id, id, true);
        } catch (kotErr) {
          console.error('❌ Automatic KOT print error:', kotErr);
        }
      }

      // Refetch full order (including synced order_items statuses) before broadcasting
      const refreshedOrder = await getOrderById(restaurant.id, id);
      if (refreshedOrder) {
        order = refreshedOrder;
      }

      // 🔔 BROADCAST UPDATE
      try {
        await pusherServer.trigger(`queue-channel-${restaurant.id}`, 'order_update', {
          type: 'order_update',
          items_updated: itemsUpdated,
          added_items: addedItemsList.length > 0 ? addedItemsList : undefined,
          restaurant_id: restaurant.id,
          order_id: id,
          ticket_number: existing.ticket_number,
          new_status: order.status,
          order_type: order.order_type,
          table_number: order.table_number,
          is_paid: order.is_paid,
          items: order.items,
          timestamp: new Date().toISOString(),
        });
        console.log(`📤 Pusher event sent: order_update for ticket #${existing.ticket_number}`);
      } catch (pushErr) {
        console.error('❌ Pusher trigger failed (order update):', pushErr);
      }
      return NextResponse.json({ success: true, data: order, message: 'Order updated' });
    }

    const finalOrder = await getOrderById(restaurant.id, id);
    return NextResponse.json({ success: true, data: finalOrder || order, message: 'Order updated' });
  } catch (error: any) {
    console.error("❌ Order Update Runtime Error:", error);
    const message = error?.message || 'Failed to update order';
    // Business-logic errors (stock, invalid transition, validation) → 400
    // Everything else (DB crash, etc.) → 500
    const isBusinessError = typeof message === 'string' && (
      message.startsWith('Insufficient stock') ||
      message.startsWith('Cannot transition') ||
      message.includes('required') ||
      message.includes('invalid') ||
      message.includes('not found') ||
      message.includes('Forbidden')
    );
    return NextResponse.json({ success: false, error: message }, { status: isBusinessError ? 400 : 500 });
  }
}

export const GET = withObservability('/api/orders/[id]', _GET);
export const PUT = withObservability('/api/orders/[id]', _PUT);
export const PATCH = PUT;
