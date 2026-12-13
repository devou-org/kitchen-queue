export interface AIKPIItem {
  label: string;
  value: string;
  subtext?: string;
  tone?: 'default' | 'success' | 'warning' | 'danger';
}

export interface AITableColumn {
  key: string;
  label: string;
  format?: 'text' | 'currency' | 'number' | 'percent' | 'date' | 'badge';
  align?: 'left' | 'right';
}

export type AIUIBlock =
  | { type: 'kpis'; title?: string; items: AIKPIItem[] }
  | { type: 'table'; title: string; columns: AITableColumn[]; rows: Record<string, any>[] }
  | {
      type: 'chart';
      chartType: 'bar' | 'line' | 'pie';
      title: string;
      xKey: string;
      yKey: string;
      yLabel?: string;
      data: Record<string, any>[];
    };

const fmtCurrency = (v: unknown) => `₹${Number(v || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export function buildUIBlocksFromToolCalls(
  toolCalls: Array<{ name: string; args?: any; result: any }>
): AIUIBlock[] {
  const blocks: AIUIBlock[] = [];

  for (const tc of toolCalls) {
    const res = tc.result;
    if (!res || res.error || res.confirmation_required) continue;

    switch (tc.name) {
      case 'getSalesSummary': {
        blocks.push({
          type: 'kpis',
          title: `Sales Summary (${res.date_from} to ${res.date_to})`,
          items: [
            { label: 'Paid Revenue', value: fmtCurrency(res.paid_revenue), tone: 'success' },
            { label: 'Paid Orders', value: String(res.paid_orders ?? 0) },
            { label: 'Avg Order Value', value: fmtCurrency(res.average_order_value) },
            {
              label: 'Cancellation Rate',
              value: `${Number(res.cancellation_rate_percent || 0)}%`,
              tone: Number(res.cancellation_rate_percent) > 10 ? 'warning' : 'default',
            },
          ],
        });
        if (Array.isArray(res.payment_breakdown) && res.payment_breakdown.length > 0) {
          blocks.push({
            type: 'chart',
            chartType: 'pie',
            title: 'Payment Method Breakdown',
            xKey: 'method',
            yKey: 'total_amount',
            yLabel: 'Revenue (₹)',
            data: res.payment_breakdown,
          });
        }
        break;
      }

      case 'getTopProducts': {
        const rows = res.top_products || [];
        if (rows.length > 0) {
          blocks.push({
            type: 'table',
            title: 'Top Selling Products',
            columns: [
              { key: 'product_name', label: 'Product', format: 'text' },
              { key: 'category', label: 'Category', format: 'text' },
              { key: 'total_quantity_sold', label: 'Qty Sold', format: 'number', align: 'right' },
              { key: 'total_revenue', label: 'Revenue', format: 'currency', align: 'right' },
            ],
            rows,
          });
        }
        break;
      }

      case 'getBottomProducts': {
        const rows = res.bottom_products || [];
        if (rows.length > 0) {
          blocks.push({
            type: 'table',
            title: 'Lowest Performing Products',
            columns: [
              { key: 'product_name', label: 'Product', format: 'text' },
              { key: 'category', label: 'Category', format: 'text' },
              { key: 'total_quantity_sold', label: 'Qty Sold', format: 'number', align: 'right' },
              { key: 'total_revenue', label: 'Revenue', format: 'currency', align: 'right' },
            ],
            rows,
          });
        }
        break;
      }

      case 'getCategoryPerformance': {
        const rows = res.categories || [];
        if (rows.length > 0) {
          blocks.push({
            type: 'chart',
            chartType: 'bar',
            title: 'Category Revenue Performance',
            xKey: 'category',
            yKey: 'category_revenue',
            yLabel: 'Revenue (₹)',
            data: rows,
          });
        }
        break;
      }

      case 'listProducts': {
        const rows = res.products || [];
        blocks.push({
          type: 'table',
          title: `Menu Products (${rows.length})`,
          columns: [
            { key: 'name', label: 'Item', format: 'text' },
            { key: 'category', label: 'Category', format: 'text' },
            { key: 'counter', label: 'Counter', format: 'text' },
            { key: 'price', label: 'Price', format: 'currency', align: 'right' },
            { key: 'stock_quantity', label: 'Stock', format: 'number', align: 'right' },
            { key: 'buffer_quantity', label: 'Buffer', format: 'number', align: 'right' },
            { key: 'status', label: 'Status', format: 'badge' },
          ],
          rows,
        });
        break;
      }

      case 'listOrders': {
        const rows = res.orders || [];
        blocks.push({
          type: 'table',
          title: `Orders (${rows.length})`,
          columns: [
            { key: 'ticket_number', label: 'Ticket #', format: 'number' },
            { key: 'customer_name', label: 'Customer', format: 'text' },
            { key: 'order_type', label: 'Type', format: 'text' },
            { key: 'status', label: 'Status', format: 'badge' },
            { key: 'total_price', label: 'Total', format: 'currency', align: 'right' },
          ],
          rows,
        });
        break;
      }

      case 'listLowStockIngredients': {
        const rows = res.ingredients || [];
        blocks.push({
          type: 'table',
          title: `Low / Out-of-Stock Ingredients (${rows.length})`,
          columns: [
            { key: 'name', label: 'Ingredient', format: 'text' },
            { key: 'category_name', label: 'Category', format: 'text' },
            { key: 'current_stock', label: 'Current', format: 'number', align: 'right' },
            { key: 'min_stock', label: 'Min', format: 'number', align: 'right' },
            { key: 'status', label: 'Status', format: 'badge' },
          ],
          rows,
        });
        break;
      }

      case 'getInventorySummary': {
        if ((res.total_ingredients ?? 0) > 0) {
          blocks.push({
            type: 'kpis',
            title: 'Inventory Ingredients Overview',
            items: [
              { label: 'Total Ingredients', value: String(res.total_ingredients ?? 0) },
              { label: 'Available', value: String(res.ingredients_available_count ?? 0), tone: 'success' },
              { label: 'Low Stock', value: String(res.ingredients_low_stock_count ?? 0), tone: 'warning' },
              { label: 'Out of Stock', value: String(res.ingredients_out_of_stock_count ?? 0), tone: 'danger' },
            ],
          });
        }
        blocks.push({
          type: 'kpis',
          title: 'Product Stock Overview',
          items: [
            { label: 'Active Products', value: String(res.total_active_products ?? 0) },
            { label: 'Available', value: String(res.available_count ?? 0), tone: 'success' },
            { label: 'Low Stock', value: String(res.low_stock_count ?? 0), tone: 'warning' },
            { label: 'Out of Stock', value: String(res.out_of_stock_count ?? 0), tone: 'danger' },
          ],
        });
        break;
      }

      case 'getTablePerformance': {
        const rows = Array.isArray(res) ? res : res.result || [];
        if (rows.length > 0) {
          blocks.push({
            type: 'table',
            title: 'Table Performance',
            columns: [
              { key: 'table_number', label: 'Table', format: 'text' },
              { key: 'capacity', label: 'Seats', format: 'number', align: 'right' },
              { key: 'sessions', label: 'Sessions', format: 'number', align: 'right' },
              { key: 'revenue', label: 'Revenue', format: 'currency', align: 'right' },
            ],
            rows,
          });
        }
        break;
      }

      case 'getFinanceSummary': {
        blocks.push({
          type: 'kpis',
          title: 'Financial Summary',
          items: [
            { label: 'Total Revenue', value: `₹${Number(res.totalRevenue || 0).toLocaleString('en-IN')}`, tone: 'success' },
            { label: 'Total Expenses', value: `₹${Number(res.totalExpenses || 0).toLocaleString('en-IN')}`, tone: 'warning' },
            {
              label: 'Net Profit',
              value: `₹${Number(res.netProfit || 0).toLocaleString('en-IN')}`,
              tone: Number(res.netProfit || 0) >= 0 ? 'success' : 'danger',
            },
            { label: 'Profit Margin', value: `${Number(res.profitMarginPercent || 0)}%` },
          ],
        });
        break;
      }

      case 'listFinanceTransactions': {
        const rows = Array.isArray(res.transactions) ? res.transactions : [];
        if (rows.length > 0) {
          blocks.push({
            type: 'table',
            title: `Finance Ledger (${rows.length})`,
            columns: [
              { key: 'transaction_date', label: 'Date', format: 'text' },
              { key: 'entry_type', label: 'Type', format: 'badge' },
              { key: 'category', label: 'Category', format: 'text' },
              { key: 'payment_method', label: 'Method', format: 'text' },
              { key: 'amount', label: 'Amount', format: 'currency', align: 'right' },
            ],
            rows,
          });
        }
        break;
      }

      case 'getOrderAndKitchenTimingAnalytics': {
        const lc = res.lifecycle_durations || {};
        const otd = res.on_time_vs_delayed || {};
        blocks.push({
          type: 'kpis',
          title: 'Order & Kitchen Timing (HH:MM)',
          items: [
            { label: 'Avg Wait Time', value: lc.customer_waiting_time?.avg || '00:00' },
            { label: 'Avg Prep Time', value: lc.kitchen_prep_duration?.avg || '00:00' },
            { label: 'Avg Completion', value: lc.total_order_completion?.avg || '00:00' },
            {
              label: 'On-Time Rate',
              value: `${otd.on_time_pct ?? 0}%`,
              tone: (otd.on_time_pct ?? 0) >= 80 ? 'success' : 'warning',
            },
          ],
        });
        if (Array.isArray(res.kitchen_by_item) && res.kitchen_by_item.length > 0) {
          blocks.push({
            type: 'table',
            title: 'Prep Time by Menu Item (HH:MM)',
            columns: [
              { key: 'item_name', label: 'Item', format: 'text' },
              { key: 'category', label: 'Category', format: 'text' },
              { key: 'orders', label: 'Orders', format: 'number', align: 'right' },
              { key: 'avg_prep_time', label: 'Avg Prep', format: 'text', align: 'right' },
              { key: 'delayed_count', label: 'Delayed', format: 'number', align: 'right' },
            ],
            rows: res.kitchen_by_item,
          });
        }
        break;
      }

      case 'getTableOperationsInsights': {
        const ov = res.overview || {};
        blocks.push({
          type: 'kpis',
          title: 'Table Operations (HH:MM)',
          items: [
            { label: 'Avg Occupancy', value: ov.occupancy_duration?.avg || '00:00' },
            { label: 'Turnover Rate', value: `${ov.table_turnover_rate ?? 0}x` },
            { label: 'Utilization', value: `${ov.table_utilization_pct ?? 0}%` },
            { label: 'Orders / Hr', value: String(ov.orders_per_hour ?? 0) },
          ],
        });
        if (Array.isArray(res.tables) && res.tables.length > 0) {
          blocks.push({
            type: 'table',
            title: 'Table Performance & Timing (HH:MM)',
            columns: [
              { key: 'table_number', label: 'Table', format: 'text' },
              { key: 'orders_count', label: 'Orders', format: 'number', align: 'right' },
              { key: 'avg_wait_time', label: 'Wait', format: 'text', align: 'right' },
              { key: 'avg_occupancy_duration', label: 'Occupancy', format: 'text', align: 'right' },
              { key: 'revenue', label: 'Revenue', format: 'currency', align: 'right' },
            ],
            rows: res.tables,
          });
        }
        break;
      }
    }
  }

  return blocks;
}

