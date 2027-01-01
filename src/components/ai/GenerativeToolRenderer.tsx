'use client';

import React from 'react';
import { getToolName, type UIMessagePart, type UIDataTypes, type UITools } from 'ai/ui';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  DollarSign,
  Info,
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
  getProductSales: 'Checking product sales',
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
  reorderCategories: 'Reorder menu categories',
  reorderMenuItems: 'Reorder menu items',
  listOrders: 'Checking orders',
  getOrderStatus: 'Checking order status',
  getOrderDetails: 'Fetching order details',
  getOrderAndKitchenTimingAnalytics: 'Analyzing kitchen timing',
  getFinanceSummary: 'Calculating P&L summary',
  listFinanceTransactions: 'Fetching ledger transactions',
  getTillReconciliation: 'Checking till reconciliation',
  createExpense: 'Record expense',
  deleteExpense: 'Delete expense',
  getInventorySummary: 'Checking inventory health',
  listLowStockIngredients: 'Checking low-stock ingredients',
  updateIngredientStock: 'Update ingredient stock',
  listIngredients: 'Looking up ingredients',
  createIngredient: 'Create ingredient',
  deleteIngredient: 'Delete ingredient',
  listRecipes: 'Looking up recipes',
  createRecipe: 'Create / update recipe',
  deleteRecipe: 'Delete recipe',
  listSuppliers: 'Looking up suppliers',
  createSupplier: 'Create supplier',
  deleteSupplier: 'Delete supplier',
  recordWastage: 'Record wastage',
  createPurchaseOrder: 'Record inventory purchase',
  deletePurchaseOrder: 'Delete purchase order',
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
  getRestaurantSettings: 'Loading restaurant settings',
  updateRestaurantSettings: 'Update restaurant settings',
  getHolidays: 'Checking public holidays',
  getWeather: 'Checking local weather',
  getLoyaltyOverview: 'Checking loyalty overview',
  listLoyaltyCustomers: 'Looking up loyalty members',
  listLoyaltyRewards: 'Looking up loyalty rewards',
  listLoyaltyTransactions: 'Checking loyalty points log',
  adjustLoyaltyPoints: 'Adjust loyalty points',
  createLoyaltyReward: 'Create loyalty reward',
  deleteLoyaltyReward: 'Delete loyalty reward',
  updateLoyaltySettings: 'Update loyalty settings',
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
  items: Array<{ label: string; value: string; accent?: string; info?: string }>;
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
              position: 'relative',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                fontSize: '10px',
                fontWeight: 600,
                color: '#64748B',
                marginBottom: '2px',
              }}
            >
              <span>{item.label}</span>
              {item.info && (
                <span
                  className="kpi-info-wrap"
                  aria-label={item.info}
                  tabIndex={0}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    color: '#94A3B8',
                    cursor: 'help',
                    position: 'relative',
                  }}
                >
                  <Info size={11} />
                  <span className="kpi-info-tooltip">{item.info}</span>
                </span>
              )}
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
      <style>{`
        .kpi-info-tooltip {
          visibility: hidden;
          opacity: 0;
          position: absolute;
          bottom: calc(100% + 6px);
          left: 50%;
          transform: translateX(-50%);
          width: 210px;
          padding: 7px 9px;
          border-radius: 8px;
          background: #0F172A;
          color: #F8FAFC;
          font-size: 10.5px;
          font-weight: 500;
          line-height: 1.4;
          text-transform: none;
          letter-spacing: normal;
          box-shadow: 0 6px 16px rgba(15, 23, 42, 0.22);
          z-index: 30;
          pointer-events: none;
          transition: opacity 0.15s ease;
        }
        .kpi-info-wrap:hover .kpi-info-tooltip,
        .kpi-info-wrap:focus .kpi-info-tooltip {
          visibility: visible;
          opacity: 1;
        }
      `}</style>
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
  approval?: { id: string; approved?: boolean };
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

  // 2. Human-in-the-loop Approval Request (Single or Bulk)
  if (toolPart.state === 'approval-requested' && toolPart.approval) {
    const approvalId = toolPart.approval.id;
    const isDelete = toolName.toLowerCase().includes('delete');
    const rawInput = (toolPart.input as Record<string, unknown>) || {};

    // Extract bulk entries if present
    const bulkList: unknown[] | null = Array.isArray(rawInput.items)
      ? rawInput.items
      : Array.isArray(rawInput.names)
      ? rawInput.names
      : Array.isArray(rawInput.product_names_or_ids)
      ? rawInput.product_names_or_ids
      : Array.isArray(rawInput.category_names_or_ids)
      ? rawInput.category_names_or_ids
      : Array.isArray(rawInput.ordered_categories)
      ? rawInput.ordered_categories
      : Array.isArray(rawInput.ordered_items)
      ? rawInput.ordered_items
      : Array.isArray(rawInput.transaction_ids)
      ? rawInput.transaction_ids
      : null;

    const isBulk = Boolean(bulkList && bulkList.length > 1);
    const hiddenIdKeys = new Set(['id', 'transaction_id', 'transaction_ids']);
    const isUuidLike = (val: unknown) =>
      typeof val === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim());

    const inputEntries = Object.entries(rawInput).filter(
      ([k, v]) =>
        v !== undefined &&
        v !== '' &&
        !hiddenIdKeys.has(k) &&
        !isUuidLike(v) &&
        !['items', 'names', 'product_names_or_ids', 'category_names_or_ids', 'ordered_categories', 'ordered_items'].includes(k)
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
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            marginBottom: '8px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
            {isDelete ? (
              <ShieldAlert size={16} color="#DC2626" style={{ flexShrink: 0 }} />
            ) : (
              <AlertTriangle size={16} color="#D97706" style={{ flexShrink: 0 }} />
            )}
            <span style={{ fontSize: '13px', fontWeight: 800, color: isDelete ? '#991B1B' : '#0F172A' }}>
              {`Approval Required: ${label}`}
            </span>
          </div>

          {isBulk && bulkList && (
            <span
              style={{
                fontSize: '10.5px',
                fontWeight: 800,
                padding: '2px 8px',
                borderRadius: '999px',
                background: isDelete ? '#FEE2E2' : `${primaryColor}18`,
                color: isDelete ? '#B91C1C' : primaryColor,
                whiteSpace: 'nowrap',
              }}
            >
              ALL • {bulkList.length} ENTRIES
            </span>
          )}
        </div>

        {bulkList && bulkList.length > 0 ? (
          <div
            style={{
              maxHeight: '210px',
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
              padding: '8px 10px',
              borderRadius: '10px',
              background: '#F8FAFC',
              border: '1px solid #E2E8F0',
              marginBottom: '10px',
            }}
          >
            {bulkList.map((entry, idx) => {
              if (typeof entry === 'string') {
                const displayStr = isUuidLike(entry) ? `Selected item #${idx + 1}` : entry;
                return (
                  <div
                    key={idx}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      fontSize: '12px',
                      padding: '4px 6px',
                      borderRadius: '6px',
                      background: '#FFFFFF',
                      border: '1px solid #F1F5F9',
                    }}
                  >
                    <span style={{ fontSize: '10.5px', fontWeight: 700, color: '#94A3B8', minWidth: '18px' }}>
                      {idx + 1}.
                    </span>
                    <span style={{ fontWeight: 700, color: '#0F172A' }}>{displayStr}</span>
                  </div>
                );
              }

              const obj = (entry as Record<string, unknown>) || {};
              const rawPrimary =
                obj.target_name ??
                obj.product_name ??
                obj.ingredient_name ??
                obj.po_number ??
                obj.name ??
                obj.product_name_or_id ??
                obj.ingredient_name_or_id ??
                obj.category;
              const primaryLabel =
                rawPrimary && !isUuidLike(rawPrimary) ? String(rawPrimary) : `Entry ${idx + 1}`;
              const usedCategoryAsPrimary =
                !obj.target_name &&
                !obj.product_name &&
                !obj.ingredient_name &&
                !obj.po_number &&
                !obj.name &&
                !obj.product_name_or_id &&
                !obj.ingredient_name_or_id &&
                Boolean(obj.category);
              const details = Object.entries(obj)
                .filter(
                  ([k, v]) =>
                    ![
                      'id',
                      'target_name',
                      'product_name',
                      'ingredient_name',
                      'po_number',
                      'name',
                      'product_name_or_id',
                      'ingredient_name_or_id',
                      ...(usedCategoryAsPrimary ? ['category'] : []),
                    ].includes(k) &&
                    v !== undefined &&
                    v !== '' &&
                    !isUuidLike(v)
                )
                .map(([k, v]) => {
                  if (k === 'price' || k === 'amount' || k === 'cost_per_unit' || k === 'total_amount') return `₹${v}`;
                  if (k === 'new_quantity' || k === 'quantity') return `Qty: ${v}`;
                  if (k === 'ingredients' && Array.isArray(v)) {
                    return v
                      .map((ing: Record<string, unknown>) => `${ing.ingredient_name}: ${ing.quantity}${ing.unit ? ` ${ing.unit}` : ''}`)
                      .join(', ');
                  }
                  if (k === 'category') return String(v);
                  return `${k.replace(/_/g, ' ')}: ${v}`;
                })
                .join(' • ');

              return (
                <div
                  key={idx}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '3px',
                    fontSize: '12px',
                    padding: '6px 8px',
                    borderRadius: '7px',
                    background: '#FFFFFF',
                    border: '1px solid #F1F5F9',
                    minWidth: 0,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px', minWidth: 0 }}>
                    <span style={{ fontSize: '10.5px', fontWeight: 700, color: '#94A3B8', flexShrink: 0 }}>
                      {idx + 1}.
                    </span>
                    <span style={{ fontWeight: 700, color: '#0F172A', wordBreak: 'break-word' }}>
                      {primaryLabel}
                    </span>
                  </div>
                  {details && (
                    <span
                      style={{
                        fontSize: '11px',
                        color: '#64748B',
                        fontWeight: 600,
                        paddingLeft: '16px',
                        wordBreak: 'break-word',
                      }}
                    >
                      {details}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          inputEntries.length > 0 && (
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
              {inputEntries.map(([k, v]) => {
                if (Array.isArray(v)) {
                  return (
                    <div
                      key={k}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '4px',
                        fontSize: '12px',
                        paddingTop: '2px',
                      }}
                    >
                      <span style={{ color: '#64748B', fontWeight: 600 }}>{k.replace(/_/g, ' ')}</span>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                        {v.map((item, idx) => {
                          if (item && typeof item === 'object') {
                            const rec = item as Record<string, unknown>;
                            const labelText =
                              rec.ingredient_name ?? rec.name ?? rec.product_name ?? `Item ${idx + 1}`;
                            const qtyText =
                              rec.quantity !== undefined
                                ? `${rec.quantity}${rec.unit ? ` ${rec.unit}` : ''}`
                                : rec.new_quantity !== undefined
                                ? `Qty: ${rec.new_quantity}`
                                : '';
                            return (
                              <span
                                key={idx}
                                style={{
                                  padding: '3px 8px',
                                  borderRadius: '6px',
                                  background: '#F8FAFC',
                                  border: '1px solid #E2E8F0',
                                  fontSize: '11.5px',
                                  fontWeight: 600,
                                  color: '#0F172A',
                                }}
                              >
                                {String(labelText)}
                                {qtyText ? ` (${qtyText})` : ''}
                              </span>
                            );
                          }
                          return (
                            <span
                              key={idx}
                              style={{
                                padding: '3px 8px',
                                borderRadius: '6px',
                                background: '#F8FAFC',
                                border: '1px solid #E2E8F0',
                                fontSize: '11.5px',
                                fontWeight: 600,
                                color: '#0F172A',
                              }}
                            >
                              {String(item)}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  );
                }

                const formattedVal =
                  v && typeof v === 'object'
                    ? Object.entries(v as Record<string, unknown>)
                        .filter(([ok, ov]) => ok !== 'id' && ov !== undefined && !isUuidLike(ov))
                        .map(([ok, ov]) => `${ok.replace(/_/g, ' ')}: ${ov}`)
                        .join(', ')
                    : ['price', 'amount', 'cost_per_unit', 'total_amount'].includes(k)
                    ? `₹${v}`
                    : String(v);

                return (
                  <div key={k} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', gap: '8px' }}>
                    <span style={{ color: '#64748B', fontWeight: 600 }}>{k.replace(/_/g, ' ')}</span>
                    <span style={{ color: '#0F172A', fontWeight: 700, textAlign: 'right' }}>{formattedVal}</span>
                  </div>
                );
              })}
            </div>
          )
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
            {isBulk && bulkList ? `Approve All (${bulkList.length} entries)` : 'Approve & Execute'}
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

  // 2b. Executing after approval response
  if (toolPart.state === 'approval-responded') {
    const approved = toolPart.approval?.approved !== false;
    return (
      <div
        style={{
          marginTop: '8px',
          padding: '10px 12px',
          borderRadius: '12px',
          background: '#F8FAFC',
          border: '1px solid #E2E8F0',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          fontSize: '12px',
          fontWeight: 700,
          color: '#0F172A',
        }}
      >
        <Loader2 size={14} style={{ animation: 'spin 0.9s linear infinite', color: primaryColor, flexShrink: 0 }} />
        <span>{approved ? `Executing ${label}…` : `Cancelling ${label}…`}</span>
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
  if (out.status === 'EXECUTED' || out.status === 'FAILED') {
    const isBulk = Boolean(out.bulk) || Number(out.totalRequested ?? 0) > 1;
    const count = Number(out.count ?? 1);
    const totalRequested = Number(out.totalRequested ?? count);
    const failedList = Array.isArray(out.failed) ? out.failed : [];
    const isFailed = out.status === 'FAILED';
    const accent = isFailed ? '#DC2626' : primaryColor;

    return (
      <div
        style={{
          marginTop: '8px',
          padding: '10px 12px',
          borderRadius: '12px',
          background: '#FFFFFF',
          border: `1px solid ${isFailed ? '#FECACA' : '#E2E8F0'}`,
          boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)',
          display: 'flex',
          flexDirection: 'column',
          gap: '6px',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
            <span
              style={{
                width: '24px',
                height: '24px',
                borderRadius: '8px',
                background: isFailed ? '#FEE2E2' : `${primaryColor}15`,
                color: accent,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              {isFailed ? <XCircle size={14} color="#DC2626" /> : <CheckCircle2 size={14} color={accent} />}
            </span>
            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  fontSize: '12.5px',
                  fontWeight: 700,
                  color: '#0F172A',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {label}
              </div>
              <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 500 }}>
                {isFailed
                  ? 'Action could not be completed'
                  : isBulk
                  ? `Updated all ${count} entries successfully`
                  : 'Action completed successfully'}
              </div>
            </div>
          </div>

          <span
            style={{
              fontSize: '10.5px',
              fontWeight: 700,
              padding: '3px 8px',
              borderRadius: '999px',
              background: isFailed ? '#FEF2F2' : `${primaryColor}14`,
              color: accent,
              whiteSpace: 'nowrap',
              flexShrink: 0,
            }}
          >
            {isBulk ? `${count}/${totalRequested} Done` : isFailed ? 'Failed' : 'Done'}
          </span>
        </div>

        {failedList.length > 0 && (
          <div
            style={{
              fontSize: '11px',
              fontWeight: 600,
              color: '#B91C1C',
              background: '#FEF2F2',
              borderRadius: '8px',
              padding: '6px 8px',
            }}
          >
            {failedList.length} failed:{' '}
            {failedList
              .slice(0, 3)
              .map((f: Record<string, unknown>) => String(f.error || 'Error'))
              .join('; ')}
          </div>
        )}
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
          { label: 'Cancellation Rate', value: `${Number(out.cancellation_rate_percent ?? out.cancellation_rate ?? 0).toFixed(1)}%` },
          { label: 'Revenue Lost', value: fmtCurrency(out.lost_revenue ?? out.revenue_lost ?? out.cancelled_revenue ?? 0), accent: '#DC2626' },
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
    const lifecycle = (out.lifecycle_durations as Record<string, { avg?: string }> | undefined) || {};
    const onTimeDelayed = (out.on_time_vs_delayed as Record<string, unknown> | undefined) || {};
    const prepVal =
      lifecycle.kitchen_prep_duration?.avg ??
      (out.avg_prep_minutes !== undefined || out.average_prep_time_minutes !== undefined
        ? `${Number(out.avg_prep_minutes ?? out.average_prep_time_minutes ?? 0).toFixed(1)} min`
        : '0m 0s');
    const waitVal =
      lifecycle.customer_waiting_time?.avg ??
      (out.avg_wait_minutes !== undefined || out.average_wait_time_minutes !== undefined
        ? `${Number(out.avg_wait_minutes ?? out.average_wait_time_minutes ?? 0).toFixed(1)} min`
        : '0m 0s');
    const onTimePct = onTimeDelayed.on_time_pct ?? out.on_time_percentage ?? out.on_time_rate ?? 0;
    const delayedOrders = onTimeDelayed.delayed_count ?? out.delayed_orders ?? 0;
    const thresholdMin = Number(onTimeDelayed.expected_prep_threshold_minutes ?? 20);

    return (
      <KPIGrid
        title="Kitchen & Order Timing"
        icon={<Clock size={14} color="#3B82F6" />}
        items={[
          { label: 'Avg Prep Time', value: String(prepVal), accent: '#3B82F6' },
          { label: 'Avg Wait Time', value: String(waitVal) },
          {
            label: 'On-Time Rate',
            value: `${Number(onTimePct).toFixed(1)}%`,
            accent: primaryColor,
            info: `Percentage of served/closed orders completed within ${thresholdMin} min (from order placed/accepted to served/closed).`,
          },
          {
            label: 'Delayed Orders',
            value: String(delayedOrders),
            accent: '#D97706',
            info: `Served/closed orders that took more than ${thresholdMin} min from order placed/accepted to served/closed (excludes cancelled/open orders).`,
          },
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
          { key: 'total_price', label: 'Total', format: 'currency' },
          { key: 'order_type', label: 'Type' },
          { key: 'order_source', label: 'Source' },
        ]}
        rows={out.orders}
      />
    );
  }

  if (toolName === 'getProductSales' && Array.isArray(out.products) && out.products.length > 0) {
    const showPaidSplit = Boolean(out.include_unpaid);
    return (
      <DynamicDataTable
        title={`Product Sales (${out.product_count ?? out.products.length})`}
        columns={[
          { key: 'product_name', label: 'Item' },
          { key: 'category', label: 'Category' },
          { key: 'total_quantity_sold', label: 'Qty', format: 'number' },
          ...(showPaidSplit
            ? [
                { key: 'paid_quantity', label: 'Paid', format: 'number' as const },
                { key: 'unpaid_quantity', label: 'Unpaid', format: 'number' as const },
              ]
            : []),
          { key: 'total_revenue', label: 'Revenue', format: 'currency' },
        ]}
        rows={out.products}
      />
    );
  }

  if (toolName === 'getOrderDetails' && Array.isArray(out.items) && out.items.length > 0) {
    return (
      <DynamicDataTable
        title={`Order #${out.ticket_number} · ${out.status} · ${fmtCurrency(out.total_price)}`}
        columns={[
          { key: 'product_name', label: 'Item' },
          { key: 'quantity', label: 'Qty', format: 'number' },
          { key: 'price_at_purchase', label: 'Price', format: 'currency' },
          { key: 'line_total', label: 'Total', format: 'currency' },
          { key: 'status', label: 'Status' },
        ]}
        rows={out.items}
      />
    );
  }

  // Finance P&L & Transactions
  if (toolName === 'getFinanceSummary') {
    const totalRevenue = out.totalRevenue ?? out.total_revenue ?? out.revenue;
    const totalExpenses = out.totalExpenses ?? out.total_expenses ?? out.expenses;
    const netProfit = out.netProfit ?? out.net_profit;
    const profitMargin = out.profitMarginPercent ?? out.profit_margin ?? out.margin ?? 0;

    return (
      <KPIGrid
        title="Financial P&L Summary"
        icon={<DollarSign size={14} color={primaryColor} />}
        items={[
          { label: 'Total Revenue', value: fmtCurrency(totalRevenue), accent: primaryColor },
          { label: 'Total Expenses', value: fmtCurrency(totalExpenses), accent: '#DC2626' },
          { label: 'Net Profit', value: fmtCurrency(netProfit), accent: Number(netProfit ?? 0) >= 0 ? primaryColor : '#DC2626' },
          { label: 'Profit Margin', value: `${Number(profitMargin).toFixed(1)}%` },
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
          { label: 'Vacant', value: String(out.available_tables ?? out.vacant_tables ?? out.vacant ?? 0), accent: primaryColor },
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

  // Loyalty Program & Rewards
  if (toolName === 'getLoyaltyOverview') {
    return (
      <KPIGrid
        title="Loyalty Program Overview"
        icon={<DollarSign size={14} color={primaryColor} />}
        items={[
          { label: 'Status', value: out.is_enabled ? 'Active' : 'Paused', accent: out.is_enabled ? primaryColor : '#DC2626' },
          { label: 'Members', value: String(out.total_members ?? 0) },
          { label: 'Active Rewards', value: String(out.active_rewards_count ?? 0) },
          { label: 'Mode', value: String(out.loyalty_mode ?? 'POINTS') },
        ]}
      />
    );
  }

  if (toolName === 'listLoyaltyCustomers' && Array.isArray(out.customers) && out.customers.length > 0) {
    return (
      <DynamicDataTable
        title={`Loyalty Members (${out.total})`}
        columns={[
          { key: 'name', label: 'Customer' },
          { key: 'phone', label: 'Phone' },
          { key: 'points_balance', label: 'Points', format: 'number' },
          { key: 'total_visits', label: 'Visits', format: 'number' },
        ]}
        rows={out.customers}
      />
    );
  }

  if (toolName === 'listLoyaltyRewards' && Array.isArray(out.rewards) && out.rewards.length > 0) {
    return (
      <DynamicDataTable
        title={`Loyalty Rewards (${out.total})`}
        columns={[
          { key: 'name', label: 'Reward' },
          { key: 'points_required', label: 'Points', format: 'number' },
          { key: 'reward_type', label: 'Type' },
          { key: 'discount_value', label: 'Value', format: 'number' },
        ]}
        rows={out.rewards}
      />
    );
  }

  return null;
}

