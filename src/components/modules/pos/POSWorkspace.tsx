'use client';
import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import toast from 'react-hot-toast';
import { formatPrice } from '@/lib/format';
import { Product, CartItem, ProductStatus } from '@/types';
import { pusherClient } from '@/lib/pusher-client';
import { productService } from '@/app/services/products.api';
import { orderService } from '@/app/services/orders.api';
import { tableService } from '@/app/services/tables.api';
import { useRestaurant } from '@/hooks/useRestaurant';
import { useParams, useSearchParams } from 'next/navigation';
import { Search, X, MapPin } from 'lucide-react';
import { printUnifiedThermalTicket, tryAutoConnectBluetooth } from '@/lib/hardware-printer';
import { useKeepAwake } from '@/hooks/useKeepAwake';
import { LayoutMaximizeToggle } from '@/components/LayoutMaximizeToggle';
import { AdminContentWrapper } from '@/components/AdminContentWrapper';
import { AdminPageHeader } from '@/components/AdminPageHeader';
import { POSCheckoutDrawer, POSOrderFormData } from '@/components/modules/pos/POSCheckoutDrawer';
import { PrinterIllustration } from '@/components/ui/PrinterIllustration';
import { ProductCustomizationModal, ProductCustomizationResult } from '@/components/modules/products/ProductCustomizationModal';
import { sortCategoriesByConfig, ConfiguredCategory } from '@/lib/category-order';
import { checkTableAssignment } from '@/lib/table-capacity';

const STATUS_BADGE: Record<ProductStatus, { label: string; class: string }> = {
  AVAILABLE: { label: 'AVAILABLE', class: 'badge badge-available' },
  LOW_STOCK: { label: 'LOW STOCK', class: 'badge badge-low-stock' },
  OUT_OF_STOCK: { label: 'OUT OF STOCK', class: 'badge badge-out-of-stock' },
};

const STATUS_ORDER: Record<ProductStatus, number> = {
  AVAILABLE: 1,
  LOW_STOCK: 1,
  OUT_OF_STOCK: 2,
};

function ProductCard({ product, quantity, onUpdate, onCustomize }: {
  product: Product;
  quantity: number;
  onUpdate: (id: string, delta: number) => void;
  onCustomize: (product: Product) => void;
}) {
  const isOut = product.status === 'OUT_OF_STOCK';
  const isCustomizable = Boolean(
    product.has_customizations ||
    (Array.isArray(product.variants) && product.variants.length > 0) ||
    (Array.isArray(product.customization_groups) && product.customization_groups.length > 0)
  );

  return (
    <div className="card animate-fade-in" style={{
      padding: 0, overflow: 'hidden', opacity: isOut ? 0.75 : 1,
      transition: 'transform 0.2s ease, box-shadow 0.2s ease',
      cursor: 'pointer',
      position: 'relative',
    }} onClick={() => {
      if (isOut) return;
      if (isCustomizable) {
        onCustomize(product);
      } else {
        onUpdate(product.id, 1);
      }
    }}>
      {/* Image */}
      <div style={{
        position: 'relative',
        height: '120px',
        background: 'white',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '14px 8px 6px 8px',
      }}>
        <img
          src={product.image_url || 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=400&h=300&fit=crop'}
          alt={product.name}
          style={{
            maxWidth: '100%',
            maxHeight: '100%',
            objectFit: 'contain',
            objectPosition: 'center',
            display: 'block',
          }}
        />
        <span className={STATUS_BADGE[product.status].class} style={{
          position: 'absolute', top: 8, left: 8, fontSize: '10px',
        }}>
          {STATUS_BADGE[product.status].label}
        </span>
      </div>

      {/* Info */}
      <div style={{ padding: '12px' }}>
        <h3 style={{ fontWeight: 700, fontSize: '14px', marginBottom: '4px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{product.name}</h3>
        <p style={{ color: 'var(--primary)', fontWeight: 700, fontSize: '14px', marginBottom: '10px' }}>
          {isCustomizable ? `From ${formatPrice(product.price)}` : formatPrice(product.price)}
        </p>

        {/* Quantity Controls */}
        {quantity > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }} onClick={e => e.stopPropagation()}>
            <button
              className="qty-btn"
              onClick={() => onUpdate(product.id, -1)}
            >−</button>
            <span style={{
              flex: 1, textAlign: 'center', fontWeight: 700, fontSize: '14px',
              color: 'var(--primary)'
            }}>{quantity}</span>
            <button
              className="qty-btn"
              onClick={() => {
                if (isCustomizable) {
                  onCustomize(product);
                } else {
                  onUpdate(product.id, 1);
                }
              }}
              disabled={isOut}
            >+</button>
          </div>
        )}
      </div>
    </div>
  );
}

export interface POSWorkspaceProps {
  initialTable?: string;
  initialMerged?: string;
  embedded?: boolean;
  onClose?: () => void;
  onOrderCreated?: () => void;
}

export function POSWorkspace({
  initialTable,
  initialMerged,
  embedded = false,
  onClose,
  onOrderCreated,
}: POSWorkspaceProps) {
  const { restaurant } = useRestaurant();
  const params = useParams();
  const searchParams = useSearchParams();
  const slug = (params?.slug as string) || restaurant?.slug || '';
  const tableParam = initialTable !== undefined ? initialTable : (searchParams?.get('table') || searchParams?.get('table_number') || '');
  const mergedParam = initialMerged !== undefined ? initialMerged : (searchParams?.get('merged') || '');

  const [products, setProducts] = useState<Product[]>([]);
  const [cart, setCart] = useState<Map<string, CartItem>>(new Map());
  const [customizingProduct, setCustomizingProduct] = useState<Product | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [categories, setCategories] = useState<string[]>(['All']);
  const configuredCategoriesRef = useRef<ConfiguredCategory[]>([]);

  const [mounted, setMounted] = useState(false);
  const isPrintStation = typeof window !== 'undefined' ? (localStorage.getItem('qdine_is_print_station') === '1') : false;
  useKeepAwake(isPrintStation);

  useEffect(() => {
    setMounted(true);
    tryAutoConnectBluetooth();
  }, []);

  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [tables, setTables] = useState<any[]>([]);
  const [orderForm, setOrderForm] = useState<POSOrderFormData>({
    customer_name: '',
    phone: '',
    table_number: tableParam || '',
    party_size: 1,
    notes: '',
    order_type: tableParam ? 'DINE_IN' : 'TAKEAWAY',
    is_paid: !tableParam,
    payment_method: 'UPI',
  });
  const [submitting, setSubmitting] = useState(false);
  const [loyaltyCustomer, setLoyaltyCustomer] = useState<any>(null);
  const [loyaltyDiscount, setLoyaltyDiscount] = useState<number>(0);

  const toastedTableRef = useRef<string | null>(null);

  useEffect(() => {
    if (tableParam) {
      const matched = tables.find(
        (t: any) =>
          String(t.table_number).trim().toLowerCase() === String(tableParam).trim().toLowerCase() ||
          (t.merged_table_numbers && t.merged_table_numbers.some((m: string) => String(m).trim().toLowerCase() === String(tableParam).trim().toLowerCase()))
      );

      let displayName = tableParam;
      if (mergedParam) {
        displayName = `${tableParam}+${mergedParam}`;
      } else if (matched) {
        if (matched.merged_table_numbers && matched.merged_table_numbers.length > 0) {
          displayName = `${matched.table_number}+${matched.merged_table_numbers.join('+')}`;
        } else if (matched.parent_table_number) {
          displayName = `${matched.parent_table_number}+${matched.table_number}`;
        }
      }

      const maxPartySize = matched
        ? Number(matched.effective_capacity || matched.capacity) || 1
        : 1;
      const freeSeats = matched
        ? Math.max(0, maxPartySize - (checkTableAssignment(matched, 1).occupiedSeats || 0))
        : 1;

      setOrderForm(prev => ({
        ...prev,
        table_number: displayName,
        party_size: freeSeats,
        order_type: 'DINE_IN',
        is_paid: false,
      }));

      if (toastedTableRef.current !== displayName) {
        toastedTableRef.current = displayName;
        toast.success(`Table #${displayName} selected for order`, { id: `pos-table-param` });
      }
    }
  }, [tableParam, mergedParam, tables]);

  useEffect(() => {
    if (orderForm.phone && orderForm.phone.trim().length >= 10 && restaurant?.modules?.LOYALTY_PROGRAM === true) {
      const slugStr = Array.isArray(slug) ? slug[0] : slug;
      fetch(`/api/admin/loyalty/customers?slug=${slugStr}&search=${encodeURIComponent(orderForm.phone.trim())}`)
        .then(res => res.json())
        .then(json => {
          if (json.success && json.data && json.data.length > 0) {
            setLoyaltyCustomer(json.data[0]);
            if (json.data[0].name && !orderForm.customer_name) {
              setOrderForm(prev => ({ ...prev, customer_name: json.data[0].name }));
            }
          } else {
            setLoyaltyCustomer(null);
          }
        })
        .catch(() => setLoyaltyCustomer(null));
    } else {
      setLoyaltyCustomer(null);
    }
  }, [orderForm.phone, slug, restaurant]);

  const fetchTables = useCallback(async () => {
    try {
      const tablesRes = await tableService.getTables();
      if (tablesRes.success && tablesRes.data) {
        setTables(tablesRes.data);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    const initPage = async () => {
      try {
        const currentSlug = Array.isArray(slug) ? slug[0] : (slug || '');
        const [res, catRes] = await Promise.all([
          productService.getProducts(),
          productService.getCategories(currentSlug).catch(() => ({ success: false, data: [] }))
        ]);

        if (res.success && res.data) {
          const parsedData = res.data.map(p => ({
            ...p,
            price: Number(p.price),
            stock_quantity: Number(p.stock_quantity),
            buffer_quantity: Number(p.buffer_quantity)
          }));
          setProducts(parsedData);

          const configured = (catRes.success && Array.isArray(catRes.data)) ? (catRes.data as ConfiguredCategory[]) : [];
          configuredCategoriesRef.current = configured;
          const productCats = parsedData.map((p: Product) => p.category?.trim()).filter((cat): cat is string => Boolean(cat));
          const sortedCats = sortCategoriesByConfig(productCats, configured);
          setCategories(['All', ...sortedCats]);
        }

        await fetchTables();
      } catch {
        toast.error('Failed to load menu');
      } finally {
        setLoading(false);
      }
    };
    initPage();
  }, [fetchTables, slug]);

  // Pusher for real-time updates
  useEffect(() => {
    if (!pusherClient || !restaurant) return;
    const channelName = restaurant.pusher_channel || `queue-channel-${restaurant.id}`;
    const channel = pusherClient.subscribe(channelName);

    channel.bind('product_updated', (updatedProduct: Product) => {
      const parsedProduct = {
        ...updatedProduct,
        price: Number(updatedProduct.price),
        stock_quantity: Number(updatedProduct.stock_quantity),
        buffer_quantity: Number(updatedProduct.buffer_quantity)
      };
      setProducts(prev => {
        const exists = prev.find(p => p.id === parsedProduct.id);
        const nextProducts = exists
          ? prev.map(p => p.id === parsedProduct.id ? { ...p, ...parsedProduct } : p)
          : [...prev, parsedProduct];

        const productCats = nextProducts.map((p: Product) => p.category?.trim()).filter((cat): cat is string => Boolean(cat));
        const sortedCats = sortCategoriesByConfig(productCats, configuredCategoriesRef.current);
        setCategories(['All', ...sortedCats]);

        return nextProducts;
      });
    });

    channel.bind('product_deleted', (data: { id: string }) => {
      setProducts(prev => {
        const nextProducts = prev.filter(p => p.id !== data.id);
        const productCats = nextProducts.map((p: Product) => p.category?.trim()).filter((cat): cat is string => Boolean(cat));
        const sortedCats = sortCategoriesByConfig(productCats, configuredCategoriesRef.current);
        setCategories(['All', ...sortedCats]);
        return nextProducts;
      });
    });

    channel.bind('new_order', () => {
      fetchTables();
    });

    channel.bind('order_update', () => {
      fetchTables();
    });

    return () => {
      channel.unbind('product_updated');
      channel.unbind('product_deleted');
      channel.unbind('new_order');
      channel.unbind('order_update');
      pusherClient?.unsubscribe(channelName);
    };
  }, [restaurant, fetchTables]);

  // Keep cart aligned with latest product availability and details
  useEffect(() => {
    if (products.length === 0 || cart.size === 0) return;

    const byId = new Map(products.map((p) => [p.id, p]));
    const newCart = new Map(cart);
    const removedNames: string[] = [];
    let changed = false;

    for (const [key, item] of cart.entries()) {
      const productId = item.product_id || key;
      const product = byId.get(productId);

      if (!product || product.status === 'OUT_OF_STOCK') {
        newCart.delete(key);
        removedNames.push(item.name);
        changed = true;
        continue;
      }

      const hasCustomizations = Boolean(
        item.selected_variant ||
        (Array.isArray(item.selected_customizations) && item.selected_customizations.length > 0)
      );
      const expectedPrice = hasCustomizations ? item.price : product.price;

      if (
        item.status !== product.status ||
        item.price !== expectedPrice ||
        item.name !== product.name ||
        item.image_url !== product.image_url
      ) {
        newCart.set(key, {
          ...item,
          status: product.status,
          price: expectedPrice,
          name: product.name,
          image_url: product.image_url,
        });
        changed = true;
      }
    }

    if (changed) {
      setCart(newCart);
    }

    if (removedNames.length > 0) {
      toast.error(`${removedNames.join(', ')} removed from cart (out of stock/deleted)`);
    }
  }, [products, cart]);

  const handleCustomizationConfirm = (res: ProductCustomizationResult) => {
    const variantId = res.selected_variant?.id || 'base';
    const custIds = res.selected_customizations.map(c => c.option_id).sort().join('_');
    const noteSuffix = res.notes ? `:::${res.notes.trim()}` : '';
    const cartKey = `${res.product.id}:::${variantId}:::${custIds}${noteSuffix}`;

    setCart(prev => {
      const next = new Map(prev);
      const existing = next.get(cartKey);
      const newQty = (existing?.quantity || 0) + res.quantity;

      next.set(cartKey, {
        product_id: res.product.id,
        name: res.product.name,
        price: res.total_unit_price,
        quantity: Math.min(newQty, 50),
        image_url: res.product.image_url,
        status: res.product.status,
        notes: res.notes || existing?.notes,
        selected_variant: res.selected_variant,
        selected_customizations: res.selected_customizations,
        customization_summary: res.customization_summary,
        cart_item_key: cartKey,
      });
      return next;
    });
    toast.success(`Added ${res.product.name} to cart`);
  };

  const handleUpdate = (idOrKey: string, delta: number) => {
    let targetKey = idOrKey;
    let existing = cart.get(idOrKey);

    // 1. If not found by direct Map key, try matching by cart_item_key
    if (!existing) {
      for (const [k, v] of cart.entries()) {
        if (v.cart_item_key === idOrKey || k === idOrKey) {
          targetKey = k;
          existing = v;
          break;
        }
      }
    }

    // 2. If still not found and idOrKey matches product_id (e.g. from ProductCard grid)
    if (!existing) {
      for (const [k, v] of cart.entries()) {
        if (v.product_id === idOrKey || k.startsWith(`${idOrKey}:::`)) {
          targetKey = k;
          existing = v;
          break;
        }
      }
    }

    // If decreasing an existing cart item (customized or standard)
    if (delta < 0 && existing) {
      const newCart = new Map(cart);
      const currentQty = existing.quantity || 0;
      const newQty = currentQty + delta;
      if (newQty <= 0) {
        newCart.delete(targetKey);
      } else {
        newCart.set(targetKey, {
          ...existing,
          quantity: Math.min(newQty, 50),
          cart_item_key: targetKey,
        });
      }
      setCart(newCart);
      return;
    }

    const productId = existing?.product_id || idOrKey;
    const product = products.find(p => String(p.id) === String(productId));
    if (!product && !existing) return;

    const isCustomizable = Boolean(
      product?.has_customizations ||
      (Array.isArray(product?.variants) && product.variants.length > 0) ||
      (Array.isArray(product?.customization_groups) && product.customization_groups.length > 0)
    );

    // If clicking "+" from product card on a customizable item and not in cart yet, open customization modal
    if (!existing && isCustomizable && delta > 0 && product) {
      setCustomizingProduct(product);
      return;
    }

    const currentStock = typeof product?.stock_quantity === 'number' ? product.stock_quantity : null;

    if (delta > 0 && product && (product.status === 'OUT_OF_STOCK' || (currentStock !== null && currentStock <= 0))) {
      toast.error(`"${product.name}" is out of stock (0 available)`);
      return;
    }

    const newCart = new Map(cart);
    const currentQty = existing?.quantity || 0;
    const newQty = currentQty + delta;

    if (delta > 0 && currentStock !== null && newQty > currentStock) {
      toast.error(`"${existing?.name || product?.name}" only has ${currentStock} available`);
      return;
    }

    // Check variant-level stock if tracked
    if (delta > 0 && existing?.selected_variant && Array.isArray(product?.variants)) {
      const vObj = product.variants.find(v => v.id === existing.selected_variant?.id);
      if (typeof vObj?.stock_quantity === 'number' && newQty > vObj.stock_quantity) {
        toast.error(`"${vObj.name}" only has ${vObj.stock_quantity} available`);
        return;
      }
    }

    if (newQty <= 0) {
      newCart.delete(targetKey);
    } else {
      newCart.set(targetKey, {
        ...(existing || {}),
        product_id: product?.id || existing?.product_id || productId,
        name: existing?.name || product?.name || '',
        price: existing?.price ?? product?.price ?? 0,
        quantity: Math.min(newQty, 50),
        image_url: existing?.image_url || product?.image_url || '',
        status: existing?.status || product?.status || 'AVAILABLE',
        notes: existing?.notes,
        selected_variant: existing?.selected_variant,
        selected_customizations: existing?.selected_customizations,
        customization_summary: existing?.customization_summary,
        cart_item_key: targetKey,
      });
    }
    setCart(newCart);
  };

  const handleUpdateNotes = (idOrKey: string, notes: string) => {
    setCart(prev => {
      const newCart = new Map(prev);
      let targetKey = idOrKey;
      let existing = newCart.get(idOrKey);
      if (!existing) {
        for (const [k, v] of newCart.entries()) {
          if (v.cart_item_key === idOrKey || k === idOrKey || v.product_id === idOrKey || k.startsWith(`${idOrKey}:::`)) {
            targetKey = k;
            existing = v;
            break;
          }
        }
      }
      if (existing) {
        newCart.set(targetKey, { ...existing, notes });
      }
      return newCart;
    });
  };

  const triggerAutoPrintBill = async (order: any, restaurantSlug: string) => {
    const savedPrinter = typeof window !== 'undefined'
      ? (localStorage.getItem('qdine_bill_printer_name') || localStorage.getItem('qdine_kot_printer_name') || 'POS-80C')
      : 'POS-80C';
    const savedType = typeof window !== 'undefined'
      ? (localStorage.getItem('qdine_bill_printer_type') || 'DEFAULT')
      : 'DEFAULT';
    const isNetwork = savedType === 'NETWORK';
    const savedAddress = (isNetwork && typeof window !== 'undefined')
      ? (localStorage.getItem('qdine_bill_printer_address') || undefined)
      : undefined;

    try {
      const isStation = typeof window !== 'undefined' ? (localStorage.getItem('qdine_is_print_station') === '1') : false;

      const res = await fetch('/api/print/bill', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-restaurant-slug': restaurantSlug,
        },
        body: JSON.stringify({
          orderId: order.id,
          printerName: savedPrinter,
          printerType: savedType,
          orderData: order,
          slug: restaurantSlug,
          isStation,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        console.warn('Auto-print bill server response:', data);
        return;
      }

      if (data.mode === 'server' || data.mode === 'agent' || (!isStation && data.broadcasted)) {
        toast.success(`Bill #${String(order.ticket_number).padStart(3, '0')} sent to ${!isStation && data.broadcasted ? 'Print Station' : 'printer'}!`, {
          icon: <PrinterIllustration size={20} status="success" />,
        });
        return;
      }

      const { printBillFromBrowser } = await import('@/lib/client-print');
      const savedBridgeUrl = typeof window !== 'undefined' ? localStorage.getItem('qdine_printer_bridge_url') : undefined;
      const clientRes = await printBillFromBrowser({
        base64Bytes: data.base64Bytes,
        billHtml: data.billHtml,
        orderData: order,
        billData: data.billData,
        printerName: data.printer || savedPrinter,
        printerAddress: savedAddress,
        printerType: savedType,
        ticketNumber: order.ticket_number,
        localBridgeUrl: savedBridgeUrl ? `${savedBridgeUrl.replace(/\/+$/, '')}/print` : undefined,
      });

      if (clientRes.success) {
        toast.success(`Auto-printed Bill #${String(order.ticket_number).padStart(3, '0')}!`, {
          icon: <PrinterIllustration size={20} status="success" />,
        });
      }
    } catch (err) {
      console.error('Auto-print bill execution error:', err);
    }
  };

  const submitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cart.size === 0) {
      toast.error('Cart is empty');
      return;
    }
    const isTakeaway = orderForm.order_type === 'TAKEAWAY';
    if (!isTakeaway && !orderForm.customer_name && !orderForm.table_number) {
      toast.error('Please provide a Customer Name or Table Number');
      return;
    }
    if (!isTakeaway && orderForm.table_number && Number(orderForm.party_size ?? 0) <= 0) {
      toast.error('Selected table has 0 free seats');
      return;
    }

    // Pre-validate cart items against current product stock
    const stockErrors: string[] = [];
    for (const [key, cartItem] of cart.entries()) {
      const prodId = cartItem.product_id || key;
      const prod = products.find(p => p.id === prodId);
      if (prod) {
        const avail = typeof prod.stock_quantity === 'number' ? prod.stock_quantity : null;
        if (prod.status === 'OUT_OF_STOCK' || (avail !== null && avail <= 0)) {
          stockErrors.push(`"${prod.name}" is out of stock (0 available)`);
        } else if (avail !== null && cartItem.quantity > avail) {
          stockErrors.push(`"${prod.name}" only has ${avail} available (${cartItem.quantity} selected)`);
        }
      }
    }
    if (stockErrors.length > 0) {
      toast.error(stockErrors.join(' • '));
      return;
    }

    if (orderForm.is_paid && (orderForm.payment_method === 'SPLIT' || orderForm.payment_method?.toUpperCase().startsWith('SPLIT'))) {
      const split = orderForm.payment_split || {};
      const activeMethods = Object.entries(split).filter(([_, val]) => Number(val) > 0);
      const allocated = Math.round(activeMethods.reduce((sum, [_, val]) => sum + Number(val), 0) * 100) / 100;
      const target = Math.round(totalPrice * 100) / 100;

      if (allocated > target + 0.009) {
        toast.error(`Split payment is overcharged by ₹${(allocated - target).toFixed(2)}. Total cannot exceed ₹${target.toFixed(2)}.`);
        return;
      }
      if (activeMethods.length !== 2) {
        toast.error('Split payment requires exactly two valid payment methods with amounts greater than ₹0.');
        return;
      }
      if (Math.abs(allocated - target) > 0.009) {
        toast.error(`Split payment incomplete. ₹${(target - allocated).toFixed(2)} remaining to be allocated.`);
        return;
      }
    }

    setSubmitting(true);
    try {
      const freeRewardProductId = orderForm.free_reward_product_id;
      const items: any[] = [];
      for (const item of cart.values()) {
        items.push({
          product_id: item.product_id,
          quantity: item.quantity,
          price_at_purchase: item.price,
          notes: item.notes?.trim() || undefined,
          selected_variant: item.selected_variant || undefined,
          selected_customizations: item.selected_customizations || undefined,
          customization_summary: item.customization_summary || undefined,
        });
      }

      if (freeRewardProductId) {
        items.push({
          product_id: freeRewardProductId,
          quantity: 1,
          price_at_purchase: 0,
        });
      }

      const phoneToUse = orderForm.phone && orderForm.phone.trim() ? orderForm.phone.trim() : undefined;
      const nameToUse = orderForm.customer_name && orderForm.customer_name.trim() ? orderForm.customer_name.trim() : (isTakeaway ? 'Takeaway Customer' : (orderForm.table_number ? `Table ${orderForm.table_number}` : 'Walk-in'));

      const discountAmount = Math.max(0, Number(orderForm.discount_amount) || 0);

      const res = await orderService.createOrder({
        customer_name: nameToUse,
        phone: phoneToUse,
        table_number: isTakeaway ? undefined : (orderForm.table_number || undefined),
        items,
        party_size: isTakeaway ? 0 : orderForm.party_size,
        notes: orderForm.notes,
        order_type: orderForm.order_type,
        is_pos: true,
        is_paid: Boolean(orderForm.is_paid),
        payment_method: orderForm.is_paid ? (orderForm.payment_method || 'CASH') : undefined,
        payment_split: orderForm.is_paid ? orderForm.payment_split : undefined,
        discount_amount: discountAmount,
        loyalty_reward_id: orderForm.selected_reward_id,
        selected_reward_id: orderForm.selected_reward_id,
      });

      if (res.success && res.data) {
        const createdOrder = res.data;

        // If a loyalty reward was selected, trigger redemption API
        if (orderForm.selected_reward_id && orderForm.phone) {
          try {
            const slugStr = Array.isArray(slug) ? slug[0] : slug;
            const redeemRes = await fetch('/api/admin/loyalty/redeem', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                slug: slugStr,
                phone: orderForm.phone.trim(),
                reward_id: orderForm.selected_reward_id,
                order_id: createdOrder.id,
              }),
            });
            const redeemJson = await redeemRes.json();
            if (redeemRes.ok && redeemJson.success) {
              const pts = Number(redeemJson.data?.reward?.points_required || 0);
              if (pts > 0) {
                toast.success(`Redeemed ${pts} loyalty points!`);
              }
            } else {
              console.error('Loyalty reward redemption failed:', redeemJson.error);
            }
          } catch (err) {
            console.error('Loyalty reward redemption call error:', err);
          }
        }

        toast.success(`Order placed successfully! Ticket #${createdOrder.ticket_number}`);

        // Check if Print Bill button was clicked
        const willPrintBill = Boolean((e as any)?.auto_print_bill ?? orderForm.auto_print_bill);

        if (willPrintBill) {
          triggerAutoPrintBill(createdOrder, slug as string);
        }

        setCart(new Map());
        setCheckoutOpen(false);
        setOrderForm({
          customer_name: '',
          phone: '',
          table_number: '',
          party_size: 1,
          notes: '',
          order_type: 'TAKEAWAY',
          is_paid: true,
          payment_method: 'UPI',
          discount_amount: 0,
          selected_reward_id: undefined,
          free_reward_product_id: undefined,
          auto_print_bill: willPrintBill,
        });
        await fetchTables();
        onOrderCreated?.();
      } else {
        toast.error(res.error || 'Failed to place order');
      }
    } catch (err) {
      toast.error('Network error');
    } finally {
      setSubmitting(false);
    }
  };

  const totalItems = useMemo(() => {
    let count = Array.from(cart.values()).reduce((s, i) => s + i.quantity, 0);
    if (orderForm.free_reward_product_id && !cart.has(orderForm.free_reward_product_id)) {
      count += 1;
    }
    return count;
  }, [cart, orderForm.free_reward_product_id]);

  const subtotal = useMemo(() => {
    let sum = 0;
    for (const item of cart.values()) {
      const isFree = Boolean(
        item.is_free_reward ||
        (orderForm.free_reward_product_id && item.product_id === orderForm.free_reward_product_id)
      );
      if (isFree) {
        sum += Math.max(0, item.quantity - 1) * item.price;
      } else {
        sum += item.price * item.quantity;
      }
    }
    return sum;
  }, [cart, orderForm.free_reward_product_id]);

  let gstAmount = 0;
  let totalPrice = subtotal;
  if (restaurant?.gst_type === 'REGULAR') {
    const rate = Number(restaurant.gst_rate) || 0;
    gstAmount = Math.round((subtotal * rate / 100) * 100) / 100;
  }
  totalPrice = Math.max(0, subtotal + gstAmount - (Number(orderForm.discount_amount) || 0));

  const filtered = products
    .filter(p => {
      const matchCat = category === 'All' || p.category === category;
      const matchSearch = p.name.toLowerCase().includes(search.toLowerCase());
      return matchCat && matchSearch;
    })
    .sort((a, b) => {
      const statusDiff = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
      if (statusDiff !== 0) return statusDiff;
      const aOrder = a.sort_order ?? 0;
      const bOrder = b.sort_order ?? 0;
      if (aOrder > 0 && bOrder > 0 && aOrder !== bOrder) return aOrder - bOrder;
      if (aOrder > 0 && bOrder <= 0) return -1;
      if (bOrder > 0 && aOrder <= 0) return 1;
      return a.name.localeCompare(b.name);
    });

  const posContent = (
    <>
      <style>{`
        .pos-page-header {
          height: 68px !important;
          min-height: 68px !important;
          display: flex !important;
          align-items: center !important;
          margin: 0 !important;
          padding: 0 20px !important;
          border-bottom: 1px solid var(--border) !important;
          background: #FFFFFF !important;
          box-sizing: border-box !important;
        }

        .pos-page-header .admin-page-header-container {
          height: 68px !important;
          min-height: 68px !important;
          display: flex !important;
          align-items: center !important;
          margin: 0 !important;
          padding: 0 !important;
          gap: 12px !important;
          width: 100% !important;
        }

        .pos-toolbar {
          display: flex !important;
          flex-wrap: nowrap !important;
          align-items: center !important;
          gap: 10px !important;
          width: 100% !important;
          min-width: 0 !important;
        }

        .pos-search-control {
          position: relative !important;
          width: 240px !important;
          flex: 0 0 240px !important;
          min-width: 140px !important;
          max-width: 300px !important;
          flex-shrink: 0 !important;
        }

        .pos-actions {
          display: flex !important;
          flex-wrap: nowrap !important;
          align-items: center !important;
          gap: 8px !important;
          margin-left: auto !important;
          flex-shrink: 0 !important;
        }

        @media (max-width: 768px) {
          .pos-page-header {
            height: auto !important;
            min-height: auto !important;
            padding: 12px 16px !important;
          }

          .pos-toolbar {
            flex-direction: row !important;
            align-items: center !important;
            gap: 10px !important;
          }

          .pos-search-control {
            flex: 1 !important;
            width: auto !important;
            min-width: 0 !important;
          }
        }
      `}</style>
      <AdminPageHeader
        className="pos-page-header"
        style={{ paddingTop: 0, minHeight: '68px', display: 'flex', alignItems: 'center', marginBottom: 0 }}
        hideMaximize={true}
        search={
          <div className="pos-toolbar">
            {/* Search Input */}
            <div className="pos-search-control">
              <Search
                size={14}
                style={{
                  position: 'absolute',
                  left: '10px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: '#94A3B8',
                  pointerEvents: 'none',
                }}
              />
              <input
                type="text"
                placeholder="Search item name..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                style={{
                  height: '38px',
                  paddingLeft: '30px',
                  paddingRight: search ? '26px' : '8px',
                  fontSize: '12px',
                  borderRadius: '8px',
                  background: 'white',
                  border: '1px solid var(--border)',
                  width: '100%',
                  boxShadow: '0 1px 2px rgba(0, 0, 0, 0.04)',
                  outline: 'none',
                  color: 'var(--text-primary)',
                }}
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  style={{
                    position: 'absolute',
                    right: '6px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    padding: '4px',
                    borderRadius: '4px',
                    color: '#94A3B8',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                  title="Clear search"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            {/* Right: Selected Table Badge & Maximize Toggle */}
            <div className="pos-actions">
              {orderForm.table_number && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '4px 10px',
                    borderRadius: '8px',
                    background: '#FEF3C7',
                    border: '1px solid #FDE68A',
                    color: '#92400E',
                    fontSize: '12px',
                    fontWeight: 700,
                  }}
                >
                  <MapPin size={13} style={{ color: '#D97706' }} />
                  <span>Table #{orderForm.table_number}</span>
                  <button
                    type="button"
                    onClick={() => setOrderForm((prev) => ({ ...prev, table_number: '' }))}
                    style={{
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      color: '#B45309',
                      padding: '2px',
                      display: 'flex',
                      alignItems: 'center',
                    }}
                    title="Clear selected table"
                  >
                    <X size={12} />
                  </button>
                </div>
              )}
              <div style={{ borderLeft: '1px solid #E2E8F0', paddingLeft: '8px', display: 'flex', alignItems: 'center', height: '32px' }}>
                {embedded && onClose ? (
                  <button
                    type="button"
                    onClick={onClose}
                    title="Close POS"
                    style={{
                      background: '#F8FAFC',
                      border: '1px solid #E2E8F0',
                      borderRadius: '8px',
                      padding: '6px',
                      cursor: 'pointer',
                      color: '#475569',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <X size={16} />
                  </button>
                ) : (
                  <LayoutMaximizeToggle />
                )}
              </div>
            </div>
          </div>
        }
      />

      <div style={{ width: '100%', maxWidth: '100%', boxSizing: 'border-box', margin: 0, padding: '20px', ...(embedded ? { flex: 1, overflowY: 'auto' } : {}) }}>

        {loading ? (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 'calc(100vh - 220px)' }}>
            <div className="loader" />
          </div>
        ) : (
          <>
            {/* Categories */}
            <div style={{ paddingBottom: '16px', display: 'flex', gap: '8px', overflowX: 'auto', scrollbarWidth: 'none' }}>
              {categories.map(cat => (
                <button
                  key={cat}
                  onClick={() => setCategory(cat)}
                  style={{
                    padding: '6px 16px',
                    borderRadius: '8px',
                    border: '1.5px solid',
                    borderColor: cat === category ? 'var(--primary)' : 'var(--border)',
                    background: cat === category ? 'var(--primary)' : 'white',
                    color: cat === category ? 'white' : 'var(--text-secondary)',
                    fontSize: '13px', fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap'
                  }}
                >{cat}</button>
              ))}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: '12px', paddingBottom: totalItems > 0 ? '90px' : '24px' }}>
              {filtered.map(product => {
                const totalQty = Array.from(cart.values())
                  .filter((item) => item.product_id === product.id)
                  .reduce((sum, item) => sum + item.quantity, 0);

                return (
                  <ProductCard
                    key={product.id}
                    product={product}
                    quantity={totalQty}
                    onUpdate={handleUpdate}
                    onCustomize={(p) => setCustomizingProduct(p)}
                  />
                );
              })}
            </div>
          </>
        )}

        {mounted && totalItems > 0 && typeof document !== 'undefined' && createPortal(
          <div
            style={{
              position: 'fixed',
              bottom: 'clamp(14px, 3vw, 24px)',
              left: 0,
              right: 0,
              padding: '0 clamp(10px, 3vw, 20px)',
              zIndex: 99999,
              pointerEvents: 'none',
              display: 'flex',
              justifyContent: 'center',
              alignItems: 'center',
              boxSizing: 'border-box',
            }}
          >
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setCheckoutOpen(true)}
              style={{
                pointerEvents: 'auto',
                width: '100%',
                maxWidth: '460px',
                borderRadius: '12px',
                height: '52px',
                fontSize: '15px',
                fontWeight: 800,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '0 clamp(12px, 2.5vw, 20px)',
                boxShadow: '0 12px 30px -4px rgba(0, 0, 0, 0.4), 0 4px 14px rgba(5, 150, 105, 0.45)',
                cursor: 'pointer',
                border: 'none',
                background: 'var(--primary, #059669)',
                color: '#FFFFFF',
                letterSpacing: '-0.01em',
                transition: 'all 0.18s cubic-bezier(0.16, 1, 0.3, 1)',
                boxSizing: 'border-box',
                minWidth: 0,
                gap: '8px',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.transform = 'translateY(-2px) scale(1.01)';
                e.currentTarget.style.boxShadow = '0 16px 36px -4px rgba(0, 0, 0, 0.45), 0 6px 18px rgba(5, 150, 105, 0.55)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.transform = 'translateY(0) scale(1)';
                e.currentTarget.style.boxShadow = '0 12px 30px -4px rgba(0, 0, 0, 0.4), 0 4px 14px rgba(5, 150, 105, 0.45)';
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 'clamp(6px, 1.5vw, 10px)', minWidth: 0, overflow: 'hidden', flexShrink: 1 }}>
                <span
                  style={{
                    background: 'rgba(255, 255, 255, 0.25)',
                    padding: '3px 10px',
                    borderRadius: '999px',
                    fontSize: 'clamp(11.5px, 1.5vw, 13px)',
                    fontWeight: 900,
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                  }}
                >
                  {totalItems} {totalItems === 1 ? 'item' : 'items'}
                </span>
                <span style={{ fontSize: 'clamp(13px, 1.8vw, 15px)', fontWeight: 800, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  View Cart &amp; Checkout
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 'clamp(4px, 1vw, 8px)', fontSize: 'clamp(14px, 1.8vw, 16px)', fontWeight: 900, flexShrink: 0, whiteSpace: 'nowrap' }}>
                <span>{formatPrice(totalPrice)}</span>
                <span style={{ fontSize: '19px', lineHeight: 1 }}>→</span>
              </div>
            </button>
          </div>,
          document.body
        )}

        <POSCheckoutDrawer
          isOpen={checkoutOpen}
          onClose={() => setCheckoutOpen(false)}
          cart={cart}
          onUpdateCart={handleUpdate}
          onUpdateCartNotes={handleUpdateNotes}
          tables={tables}
          restaurant={restaurant}
          orderForm={orderForm}
          setOrderForm={setOrderForm}
          onSubmitOrder={submitOrder}
          submitting={submitting}
          hideOrderType={Boolean(tableParam)}
        />

        <ProductCustomizationModal
          isOpen={Boolean(customizingProduct)}
          product={customizingProduct}
          onClose={() => setCustomizingProduct(null)}
          onConfirm={handleCustomizationConfirm}
        />
      </div>
    </>
  );

  if (embedded) {
    return (
      <div style={{ height: '100%', display: 'flex', flexDirection: 'column', background: '#FFFFFF', overflow: 'hidden', position: 'relative' }}>
        {posContent}
      </div>
    );
  }

  return (
    <AdminContentWrapper fullWidth style={{ paddingTop: 0, paddingLeft: 0, paddingRight: 0, maxWidth: '100%', paddingBottom: '90px' }}>
      {posContent}
    </AdminContentWrapper>
  );
}

