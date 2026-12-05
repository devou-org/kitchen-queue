// ============================================
// RENJZ KITCHEN - TypeScript Types
// ============================================

export type ProductStatus = 'AVAILABLE' | 'LOW_STOCK' | 'OUT_OF_STOCK';
export type KitchenMode = 'KOT' | 'KDS';
export type OrderStatus =
  | 'PENDING'
  | 'PREPARING'
  | 'READY'
  | 'SERVED'
  | 'CLOSED'
  | 'CANCELLED'
  | 'EXPIRED'
  | string;
export type OrderItemStatus =
  | 'PENDING'
  | 'PREPARING'
  | 'READY'
  | 'SERVED'
  | 'CANCELLED'
  | 'REJECTED'
  | string;
export type OrderType = 'DINE_IN' | 'TAKEAWAY' | 'DELIVERY';

export interface User {
  id: string;
  phone: string;
  name: string | null;
  email: string | null;
  is_admin: boolean;
  created_at: string;
}

export interface ProductVariant {
  id: string;
  name: string;
  price: number;
  stock_quantity?: number | null;
  recipe_multiplier?: number | null;
  inventory_item_id?: string | null;
  inventory_deduct_qty?: number | null;
  is_default?: boolean;
}

export interface CustomizationOption {
  id: string;
  name: string;
  price: number;
  stock_quantity?: number | null;
  inventory_item_id?: string | null;
  inventory_deduct_qty?: number | null;
  inventory_unit?: string | null;
  is_default?: boolean;
}

export interface CustomizationGroup {
  id: string;
  name: string;
  min_selection: number;
  max_selection: number;
  options: CustomizationOption[];
}

export interface SelectedVariantSnapshot {
  id: string;
  name: string;
  price: number;
}

export interface SelectedCustomizationSnapshot {
  group_id: string;
  group_name: string;
  option_id: string;
  option_name: string;
  price: number;
}

export interface Product {
  id: string;
  name: string;
  description: string;
  price: number;
  image_url: string;
  stock_quantity: number;
  buffer_quantity: number;
  status: ProductStatus;
  category: string;
  is_active: boolean;
  dietary_preference?: string;
  counter?: string;
  sort_order?: number;
  has_customizations?: boolean;
  variants?: ProductVariant[];
  customization_groups?: CustomizationGroup[];
  created_at: string;
  updated_at: string;
}

export interface OrderItem {
  id: string;
  order_id: string;
  product_id: string;
  quantity: number;
  price_at_purchase: number;
  product_name?: string;
  product_image?: string;
  counter?: string;
  status?: string;
  prepared_at?: string;
  ready_at?: string;
  served_at?: string;
  notes?: string;
  selected_variant?: SelectedVariantSnapshot | null;
  selected_customizations?: SelectedCustomizationSnapshot[];
  customization_summary?: string | null;
}

export interface Order {
  id: string;
  ticket_number: number;
  customer_name: string;
  phone?: string | null;
  user_id?: string | null;
  total_price: number;
  subtotal?: number;
  discount_amount?: number;
  gst_amount?: number;
  gst_rate?: number;
  gst_type?: 'NONE' | 'REGULAR' | 'COMPOSITION' | string;
  status: OrderStatus;
  is_paid: boolean;
  notes?: string;
  party_size?: number;
  table_number?: string;
  order_type?: OrderType | string;
  payment_method?: string;
  payment_split?: Record<string, number> | null;
  created_at: string;
  completed_at?: string | null;
  pending_at?: string | null;
  preparing_at?: string | null;
  ready_at?: string | null;
  served_at?: string | null;
  closed_at?: string | null;
  paid_at?: string | null;
  updated_at: string;
  items?: OrderItem[];
  queue_position?: number;
  queue_id?: string;
  staff_name?: string;
}

export interface QueueState {
  id: number;
  current_queue_number: number;
  last_served_number: number;
  created_at: string;
  updated_at: string;
}

export interface QueueHistory {
  id: string;
  action: string;
  queue_number: number | null;
  details_json: Record<string, unknown> | null;
  created_at: string;
}

export interface AnalyticsDaily {
  id: string;
  date: string;
  total_orders: number;
  revenue: number;
  avg_wait_time: number;
  peak_hour: number | null;
  created_at: string;
}

export interface CartItem {
  product_id: string;
  name: string;
  price: number;
  quantity: number;
  image_url: string;
  status: ProductStatus;
  original_price?: number;
  is_free_reward?: boolean;
  notes?: string;
  item_note?: string;
  selected_variant?: SelectedVariantSnapshot | null;
  selected_customizations?: SelectedCustomizationSnapshot[];
  customization_summary?: string | null;
  cart_item_key?: string;
}

// API Response types
export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  message?: string;
  error?: string;
}

export interface PaginatedResponse<T> extends ApiResponse<T[]> {
  total: number;
  page: number;
  per_page: number;
}

// SSE Event types
export interface QueueUpdateEvent {
  type: 'queue_update' | 'product_update' | 'heartbeat';
  queue_number?: number;
  last_served_number?: number;
  timestamp: string;
  product_id?: string;
  product_status?: ProductStatus;
}

// Analytics types
export interface PeakHourData {
  hour: number;
  order_count: number;
  revenue: number;
}

export interface TopProductData {
  product_id: string;
  name: string;
  total_units: number;
  revenue: number;
  percentage: number;
}

export interface QueueMetricData {
  date: string;
  avg_wait_time: number;
  customers_served: number;
}

export interface DashboardStats {
  revenue_today: number;
  orders_today: number;
  avg_order_value: number;
  current_queue_number: number;
  pending_orders: number;
  low_stock_items: number;
  peak_hour: string;
}

export interface OrderFilters {
  status?: string;
  status_in?: string;
  date_from?: string;
  date_to?: string;
  phone?: string;
  payment_method?: string;
  order_type?: string;
  sort?: 'ASC' | 'DESC';
  page?: number;
  per_page?: number;
}
export interface Counter {
  id: string;
  restaurant_id: string;
  name: string;
  code?: string | null;
  display_order?: number;
  is_active: boolean;
  printer_name?: string | null;
  printer_type?: 'DEFAULT' | 'BLUETOOTH' | 'USB' | 'NETWORK' | string | null;
  printer_address?: string | null;
  created_at?: string;
  updated_at?: string;
}
