'use client';

import React from 'react';
import { getToolName, type UIMessagePart, type UIDataTypes, type UITools } from 'ai/ui';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  DollarSign,
  Loader2,
  Package,
  ShieldAlert,
  Utensils,
  XCircle,
} from 'lucide-react';
import { SalesTrendChart } from './SalesTrendChart';
import { AIAnalyticsChart } from './AIAnalyticsChart';
import { DynamicDataTable } from './DynamicDataTable';

const TOOL_LABELS: Record<string, string> = {
  getSalesSummary: 'Fetching sales summary',
  getSalesTrend: 'Analyzing sales trends',
  getHourlySales: 'Checking peak rush hours',
  getTopProducts: 'Finding top-selling items',
  getBottomProducts: 'Finding slowest-moving items',
  getCategoryPerformance: 'Reviewing category performance',
  getAverageOrderValue: 'Calculating average order value',
  getCancellationRate: 'Checking order cancellations',
  comparePeriods: 'Comparing periods',
  listProducts: 'Looking up menu items',
  createProduct: 'Create menu product',
  updateProduct: 'Update menu product',
  deleteProduct: 'Delete menu product',
  listCategories: 'Looking up categories',
  createCategory: 'Create menu category',
  deleteCategory: 'Delete menu category',
  listOrders: 'Checking orders',
  getOrderStatus: 'Checking order status',
  getOrderAndKitchenTimingAnalytics: 'Analyzing kitchen timing',
  getFinanceSummary: 'Calculating P&L summary',
  listFinanceTransactions: 'Fetching ledger transactions',
  getTillReconciliation: 'Checking till reconciliation',
  createExpense: 'Record expense',
  deleteExpense: 'Delete expense',
  getInventorySummary: 'Checking inventory health',
  listLowStockIngredients: 'Checking low-stock ingredients',
  updateIngredientStock: 'Update ingredient stock',
  getTableOccupancy: 'Checking live table occupancy',
  getTableTurnover: 'Calculating table turnover',
  getAverageTableTurnTime: 'Measuring table turn time',
  getTableUtilization: 'Checking seat utilization',
  getTableUsageByHour: 'Analyzing hourly table usage',
  getTablePerformance: 'Reviewing table performance',
  getTopTablesByRevenue: 'Finding top revenue tables',
  getBottomTablesByRevenue: 'Finding lowest revenue tables',
  getTableCapacityPerformance: 'Comparing table capacities',
  getRevenuePerTableHour: 'Calculating revenue per table hour',
  getTableOperationsInsights: 'Analyzing floor operations',
  searchRestaurantKnowledge: 'Checking restaurant config',
  getHolidays: 'Checking public holidays',
  getWeather: 'Checking local weather',
};

function fmtCurrency(val: unknown): string {
  const num = Number(val ?? 0);
  if (Number.isNaN(num)) return '₹0';
  return `₹${num.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function KPIGrid({
  title,
  icon,
  items,
}: {
  title: string;
  icon: React.ReactNode;
  items: Array<{ label: string; value: string; accent?: string }>;
}) {
  return (
    <div
      style={{
        marginTop: '10px',
        padding: '12px',
        borderRadius: '14px',
        border: '1px solid #E2E8F0',
        background: '#FFFFFF',
        boxShadow: '0 2px 10px rgba(15, 23, 42, 0.04)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
          fontSize: '11px',
          fontWeight: 800,
          color: '#0F172A',
          textTransform: 'uppercase',
          letterSpacing: '0.04em',
          marginBottom: '10px',
        }}
      >
        {icon}
        <span>{title}</span>
      </div>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(115px, 1fr))',
          gap: '8px',
        }}
      >
        {items.map((item, idx) => (
          <div
            key={idx}
            style={{
              padding: '8px 10px',
              borderRadius: '10px',
              background: '#F8FAFC',
              border: '1px solid #F1F5F9',
            }}
          >
            <div style={{ fontSize: '10px', fontWeight: 600, color: '#64748B', marginBottom: '2px' }}>
              {item.label}
            </div>
            <div
              style={{
                fontSize: '13.5px',
                fontWeight: 800,
                color: item.accent || '#0F172A',
              }}
            >
              {item.value}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

interface ToolPartShape {
  type: string;
  toolCallId?: string;
  state?: string;
  input?: unknown;
  output?: unknown;
  errorText?: string;
  approval?: { id: string };
}

export function GenerativeToolRenderer({
  part,
  primaryColor = '#059669',
  onApprove,
  onDeny,
}: {
  part: UIMessagePart<UIDataTypes, UITools>;
  primaryColor?: string;
  onApprove: (approvalId: string) => void;
  onDeny: (approvalId: string) => void;
}) {
  if (part.type !== 'dynamic-tool' && !part.type.startsWith('tool-')) {
    return null;
  }

  const toolPart = part as unknown as ToolPartShape;
  const toolName = getToolName(part as Parameters<typeof getToolName>[0]);
  const label = TOOL_LABELS[toolName] || toolName;

  // 1. Streaming / Running state with shimmer skeleton
  if (toolPart.state === 'input-streaming' || toolPart.state === 'input-available') {
    return (
      <div
        style={{
          marginTop: '8px',
          padding: '10px 12px',
          borderRadius: '12px',
          background: '#F8FAFC',
          border: '1px solid #E2E8F0',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', fontWeight: 700, color: '#0F172A' }}>
          <Loader2 size={14} style={{ animation: 'spin 0.9s linear infinite', color: primaryColor, flexShrink: 0 }} />
          <span>{label}…</span>
        </div>
        <div
          style={{
            height: '8px',
            width: '78%',
            borderRadius: '999px',
            background: 'linear-gradient(90deg, #E2E8F0 25%, #F1F5F9 50%, #E2E8F0 75%)',
            backgroundSize: '200% 100%',
            animation: 'aiShimmer 1.4s infinite linear',
          }}
        />
      </div>
    );
  }

  // 2. Human-in-the-loop Approval Request
  if (toolPart.state === 'approval-requested' && toolPart.approval) {
    const approvalId = toolPart.approval.id;
    const isDelete = toolName.toLowerCase().includes('delete');
    const inputEntries = Object.entries((toolPart.input as Record<string, unknown>) || {}).filter(
      ([, v]) => v !== undefined && v !== ''
    );

    return (
      <div
        style={{
          marginTop: '10px',
          padding: '12px 14px',
          borderRadius: '14px',
          border: isDelete ? '1.5px solid #FECACA' : '1px solid #CBD5E1',
          background: isDelete ? '#FEF2F2' : '#FFFFFF',
          boxShadow: '0 4px 12px rgba(15, 23, 42, 0.06)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
          {isDelete ? (
            <ShieldAlert size={16} color="#DC2626" />
          ) : (
            <AlertTriangle size={16} color="#D97706" />
          )}
          <span style={{ fontSize: '13px', fontWeight: 800, color: isDelete ? '#991B1B' : '#0F172A' }}>
            Approval Required: {label}
          </span>
        </div>

        {inputEntries.length > 0 && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '5px',
              padding: '8px 10px',
              borderRadius: '8px',
              background: '#FFFFFF',
              border: '1px solid #E2E8F0',
              marginBottom: '10px',
            }}
          >
            {inputEntries.map(([k, v]) => (
              <div key={k} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', gap: '8px' }}>
                <span style={{ color: '#64748B', fontWeight: 600 }}>{k.replace(/_/g, ' ')}</span>
                <span style={{ color: '#0F172A', fontWeight: 700 }}>{String(v)}</span>
              </div>
            ))}
          </div>
        )}

        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            type="button"
            onClick={() => onApprove(approvalId)}
            style={{
              flex: 1,
              padding: '7px 12px',
              borderRadius: '8px',
              border: 'none',
              background: isDelete ? '#DC2626' : primaryColor,
              color: '#FFFFFF',
              fontSize: '12px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Approve & Execute
          </button>
          <button
            type="button"
            onClick={() => onDeny(approvalId)}
            style={{
              padding: '7px 12px',
              borderRadius: '8px',
              border: '1px solid #CBD5E1',
              background: '#FFFFFF',
              color: '#475569',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Cancel
          </button>
        </div>
      </div>
    );
  }

  // 3. Denied or Error states
  if (toolPart.state === 'output-denied') {
    return (
      <div
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '6px',
          marginTop: '6px',
          padding: '6px 10px',
          borderRadius: '8px',
          background: '#F8FAFC',
          border: '1px solid #E2E8F0',
          fontSize: '11.5px',
          color: '#64748B',
          fontWeight: 600,
        }}
      >
        <XCircle size={13} color="#64748B" />
        <span>Cancelled: {label}</span>
      </div>
    );
  }

  if (toolPart.state === 'output-error') {
    return (
      <div
        style={{
          marginTop: '6px',
          padding: '8px 10px',
          borderRadius: '8px',
          background: '#FEF2F2',
          border: '1px solid #FECACA',
          fontSize: '12px',
          color: '#991B1B',
        }}
      >
        {toolPart.errorText || `Failed to run ${label}`}
      </div>
    );
  }

  if (toolPart.state !== 'output-available') {
    return null;
  }

  const out = toolPart.output as Record<string, unknown> | undefined;
  if (!out) return null;

  // 4. Generative UI per domain tool output
  if (out.status === 'EXECUTED') {
    return (
      <div
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '6px',
          marginTop: '8px',
          padding: '7px 11px',
          borderRadius: '10px',
          background: '#ECFDF5',
          border: '1px solid #A7F3D0',
          fontSize: '12px',
          fontWeight: 700,
          color: '#065F46',
        }}
      >
        <CheckCircle2 size={14} color="#059669" />
        <span>Completed: {label}</span>
      </div>
    );
  }

  // Sales Charts (reusing SalesTrendChart for supported chart tools)
  if (
    [
      'getHourlySales',
      'getSalesTrend',
      'getCategoryPerformance',
      'comparePeriods',
      'getTopProducts',
      'getBottomProducts',
    ].includes(toolName)
  ) {
    return <SalesTrendChart toolCalls={[{ name: toolName, args: toolPart.input, result: out }]} primaryColor={primaryColor} />;
  }

  // Sales Summary KPI Card
  if (toolName === 'getSalesSummary') {
    return (
      <KPIGrid
        title="Sales Summary"
        icon={<DollarSign size={14} color={primaryColor} />}
        items={[
          { label: 'Gross Revenue', value: fmtCurrency(out.gross_revenue ?? out.total_revenue), accent: primaryColor },
          { label: 'Paid Revenue', value: fmtCurrency(out.paid_revenue ?? out.net_revenue) },
          { label: 'Total Orders', value: String(out.total_orders ?? out.order_count ?? 0) },
          { label: 'Avg Order Value', value: fmtCurrency(out.average_order_value ?? out.aov) },
        ]}
      />
    );
  }

  if (toolName === 'getAverageOrderValue') {
    return (
      <KPIGrid
        title="Average Order Value"
        icon={<DollarSign size={14} color={primaryColor} />}
        items={[
          { label: 'AOV', value: fmtCurrency(out.average_order_value ?? out.aov), accent: primaryColor },
          { label: 'Total Revenue', value: fmtCurrency(out.total_revenue ?? out.revenue) },
          { label: 'Orders', value: String(out.order_count ?? out.total_orders ?? 0) },
        ]}
      />
    );
  }

  if (toolName === 'getCancellationRate') {
    return (
      <KPIGrid
        title="Cancellation Insights"
        icon={<AlertTriangle size={14} color="#DC2626" />}
        items={[
          { label: 'Cancelled Orders', value: String(out.cancelled_orders ?? out.cancelled_count ?? 0), accent: '#DC2626' },
          { label: 'Cancellation Rate', value: `${Number(out.cancellation_rate ?? 0).toFixed(1)}%` },
          { label: 'Revenue Lost', value: fmtCurrency(out.revenue_lost ?? out.cancelled_revenue ?? 0), accent: '#DC2626' },
        ]}
      />
    );
  }

  // Inventory & Low Stock
  if (toolName === 'getInventorySummary') {
    return (
      <KPIGrid
        title="Inventory Health"
        icon={<Package size={14} color={primaryColor} />}
        items={[
          { label: 'Total Ingredients', value: String(out.total_items ?? out.total ?? 0) },
          { label: 'Low Stock', value: String(out.low_stock_count ?? 0), accent: '#D97706' },
          { label: 'Out of Stock', value: String(out.out_of_stock_count ?? 0), accent: '#DC2626' },
        ]}
      />
    );
  }

  if (toolName === 'listLowStockIngredients') {
    const items = (Array.isArray(out) ? out : out.items || out.ingredients || []) as Array<Record<string, unknown>>;
    if (items.length === 0) return null;
    return (
      <DynamicDataTable
        title="Low-Stock Ingredients"
        columns={[
          { key: 'name', label: 'Ingredient' },
          { key: 'current_stock', label: 'Stock', format: 'number' },
          { key: 'min_stock_level', label: 'Min Level', format: 'number' },
          { key: 'unit', label: 'Unit' },
        ]}
        rows={items}
      />
    );
  }

  // Kitchen & Order Timing
  if (toolName === 'getOrderAndKitchenTimingAnalytics') {
    return (
      <KPIGrid
        title="Kitchen & Order Timing"
        icon={<Clock size={14} color="#3B82F6" />}
        items={[
          { label: 'Avg Prep Time', value: `${Number(out.avg_prep_minutes ?? out.average_prep_time_minutes ?? 0).toFixed(1)} min`, accent: '#3B82F6' },
          { label: 'Avg Wait Time', value: `${Number(out.avg_wait_minutes ?? out.average_wait_time_minutes ?? 0).toFixed(1)} min` },
          { label: 'On-Time Rate', value: `${Number(out.on_time_percentage ?? out.on_time_rate ?? 0).toFixed(1)}%`, accent: primaryColor },
          { label: 'Delayed Orders', value: String(out.delayed_orders ?? 0), accent: '#D97706' },
        ]}
      />
    );
  }

  if (toolName === 'listOrders' && Array.isArray(out.orders) && out.orders.length > 0) {
    return (
      <DynamicDataTable
        title={`Orders (${out.total})`}
        columns={[
          { key: 'ticket_number', label: 'Ticket' },
          { key: 'status', label: 'Status' },
          { key: 'total_amount', label: 'Total', format: 'currency' },
          { key: 'order_type', label: 'Type' },
        ]}
        rows={out.orders}
      />
    );
  }

  // Finance P&L & Transactions
  if (toolName === 'getFinanceSummary') {
    return (
      <KPIGrid
        title="Financial P&L Summary"
        icon={<DollarSign size={14} color={primaryColor} />}
        items={[
          { label: 'Total Revenue', value: fmtCurrency(out.total_revenue ?? out.revenue), accent: primaryColor },
          { label: 'Total Expenses', value: fmtCurrency(out.total_expenses ?? out.expenses), accent: '#DC2626' },
          { label: 'Net Profit', value: fmtCurrency(out.net_profit), accent: Number(out.net_profit ?? 0) >= 0 ? primaryColor : '#DC2626' },
          { label: 'Profit Margin', value: `${Number(out.profit_margin ?? out.margin ?? 0).toFixed(1)}%` },
        ]}
      />
    );
  }

  if (toolName === 'listFinanceTransactions' && Array.isArray(out.transactions) && out.transactions.length > 0) {
    return (
      <DynamicDataTable
        title="Finance Ledger"
        columns={[
          { key: 'transaction_date', label: 'Date', format: 'date' },
          { key: 'category', label: 'Category' },
          { key: 'entry_type', label: 'Type' },
          { key: 'amount', label: 'Amount', format: 'currency' },
        ]}
        rows={out.transactions}
      />
    );
  }

  // Tables & Floor Performance
  if (toolName === 'getTableOccupancy') {
    return (
      <KPIGrid
        title="Live Table Occupancy"
        icon={<Utensils size={14} color={primaryColor} />}
        items={[
          { label: 'Occupied', value: String(out.occupied_tables ?? out.occupied ?? 0), accent: '#D97706' },
          { label: 'Vacant', value: String(out.vacant_tables ?? out.vacant ?? 0), accent: primaryColor },
          { label: 'Total Tables', value: String(out.total_tables ?? out.total ?? 0) },
          { label: 'Occupancy', value: `${Number(out.occupancy_rate ?? 0).toFixed(1)}%` },
        ]}
      />
    );
  }

  if (
    ['getTablePerformance', 'getTopTablesByRevenue', 'getBottomTablesByRevenue'].includes(toolName)
  ) {
    const rows = (Array.isArray(out) ? out : out.tables || out.performance || []) as Array<Record<string, unknown>>;
    if (rows.length > 0) {
      return (
        <AIAnalyticsChart
          chartType="bar"
          title={label}
          xKey={rows[0].table_number ? 'table_number' : 'table_name'}
          yKey={rows[0].total_revenue !== undefined ? 'total_revenue' : 'revenue'}
          data={rows.slice(0, 8)}
          primaryColor={primaryColor}
        />
      );
    }
  }

  if (toolName === 'listProducts' && Array.isArray(out.products) && out.products.length > 0) {
    return (
      <DynamicDataTable
        title={`Menu Products (${out.total})`}
        columns={[
          { key: 'name', label: 'Item' },
          { key: 'category', label: 'Category' },
          { key: 'price', label: 'Price', format: 'currency' },
          { key: 'status', label: 'Status' },
        ]}
        rows={out.products}
      />
    );
  }

  return null;
}

