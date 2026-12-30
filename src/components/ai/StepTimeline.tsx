'use client';

import React, { useState } from 'react';
import { getToolName, isToolUIPart, type UIMessagePart, type UIDataTypes, type UITools } from 'ai';
import { Check, ChevronDown, ChevronUp, Loader2, Sparkles, XCircle, AlertTriangle } from 'lucide-react';

const STEP_LABELS: Record<string, { running: string; done: string; error: string }> = {
  getSalesSummary: { running: 'Fetching sales summary', done: 'Fetched sales summary', error: 'Failed sales summary' },
  getSalesTrend: { running: 'Analyzing sales trends', done: 'Analyzed sales trends', error: 'Failed sales trends' },
  getHourlySales: { running: 'Checking hourly sales', done: 'Checked hourly sales', error: 'Failed hourly sales' },
  getTopProducts: { running: 'Finding top-selling items', done: 'Found top-selling items', error: 'Failed top items' },
  getBottomProducts: { running: 'Finding slowest items', done: 'Found slowest items', error: 'Failed slowest items' },
  getCategoryPerformance: { running: 'Reviewing category sales', done: 'Reviewed category sales', error: 'Failed category sales' },
  getAverageOrderValue: { running: 'Calculating AOV', done: 'Calculated AOV', error: 'Failed AOV' },
  getCancellationRate: { running: 'Checking cancellations', done: 'Checked cancellations', error: 'Failed cancellations' },
  comparePeriods: { running: 'Comparing periods', done: 'Compared periods', error: 'Failed period comparison' },
  listProducts: { running: 'Looking up menu items', done: 'Looked up menu items', error: 'Failed menu lookup' },
  createProduct: { running: 'Creating menu product', done: 'Created menu product', error: 'Cancelled product creation' },
  updateProduct: { running: 'Updating menu product', done: 'Updated menu product', error: 'Cancelled product update' },
  deleteProduct: { running: 'Deleting menu product', done: 'Deleted menu product', error: 'Cancelled product deletion' },
  listCategories: { running: 'Looking up categories', done: 'Looked up categories', error: 'Failed categories' },
  createCategory: { running: 'Creating category', done: 'Created category', error: 'Cancelled category creation' },
  deleteCategory: { running: 'Deleting category', done: 'Deleted category', error: 'Cancelled category deletion' },
  reorderCategories: { running: 'Reordering categories', done: 'Reordered categories', error: 'Cancelled category reorder' },
  reorderMenuItems: { running: 'Reordering menu items', done: 'Reordered menu items', error: 'Cancelled menu item reorder' },
  listOrders: { running: 'Checking recent orders', done: 'Checked recent orders', error: 'Failed orders lookup' },
  getOrderStatus: { running: 'Checking order status', done: 'Checked order status', error: 'Failed order status' },
  getOrderAndKitchenTimingAnalytics: { running: 'Analyzing kitchen timing', done: 'Analyzed kitchen timing', error: 'Failed kitchen timing' },
  getFinanceSummary: { running: 'Calculating P&L summary', done: 'Calculated P&L summary', error: 'Failed P&L summary' },
  listFinanceTransactions: { running: 'Fetching ledger entries', done: 'Fetched ledger entries', error: 'Failed ledger entries' },
  getTillReconciliation: { running: 'Checking till reconciliation', done: 'Checked till reconciliation', error: 'Failed till check' },
  createExpense: { running: 'Recording expense', done: 'Recorded expense', error: 'Cancelled expense' },
  deleteExpense: { running: 'Deleting expense', done: 'Deleted expense', error: 'Cancelled expense deletion' },
  getInventorySummary: { running: 'Checking inventory levels', done: 'Checked inventory levels', error: 'Failed inventory check' },
  listLowStockIngredients: { running: 'Checking low-stock items', done: 'Checked low-stock items', error: 'Failed low-stock check' },
  updateIngredientStock: { running: 'Updating ingredient stock', done: 'Updated ingredient stock', error: 'Cancelled stock update' },
  listIngredients: { running: 'Looking up ingredients', done: 'Looked up ingredients', error: 'Failed ingredients lookup' },
  createIngredient: { running: 'Creating ingredient', done: 'Created ingredient', error: 'Cancelled ingredient creation' },
  deleteIngredient: { running: 'Deleting ingredient', done: 'Deleted ingredient', error: 'Cancelled ingredient deletion' },
  listRecipes: { running: 'Looking up recipes', done: 'Looked up recipes', error: 'Failed recipes lookup' },
  createRecipe: { running: 'Saving recipe', done: 'Saved recipe', error: 'Cancelled recipe creation' },
  deleteRecipe: { running: 'Deleting recipe', done: 'Deleted recipe', error: 'Cancelled recipe deletion' },
  listSuppliers: { running: 'Looking up suppliers', done: 'Looked up suppliers', error: 'Failed suppliers lookup' },
  createSupplier: { running: 'Creating supplier', done: 'Created supplier', error: 'Cancelled supplier creation' },
  deleteSupplier: { running: 'Deleting supplier', done: 'Deleted supplier', error: 'Cancelled supplier deletion' },
  recordWastage: { running: 'Recording wastage', done: 'Recorded wastage', error: 'Cancelled wastage record' },
  createPurchaseOrder: { running: 'Recording inventory purchase', done: 'Recorded inventory purchase', error: 'Cancelled inventory purchase' },
  deletePurchaseOrder: { running: 'Deleting purchase order', done: 'Deleted purchase order', error: 'Cancelled PO deletion' },
  getTableOccupancy: { running: 'Checking table occupancy', done: 'Checked table occupancy', error: 'Failed table occupancy' },
  getTableTurnover: { running: 'Calculating table turnover', done: 'Calculated table turnover', error: 'Failed table turnover' },
  getAverageTableTurnTime: { running: 'Measuring turn time', done: 'Measured turn time', error: 'Failed turn time' },
  getTableUtilization: { running: 'Checking seat utilization', done: 'Checked seat utilization', error: 'Failed seat utilization' },
  getTableUsageByHour: { running: 'Analyzing hourly table usage', done: 'Analyzed hourly table usage', error: 'Failed hourly usage' },
  getTablePerformance: { running: 'Reviewing table performance', done: 'Reviewed table performance', error: 'Failed table performance' },
  getTopTablesByRevenue: { running: 'Finding top tables', done: 'Found top tables', error: 'Failed top tables' },
  getBottomTablesByRevenue: { running: 'Finding bottom tables', done: 'Found bottom tables', error: 'Failed bottom tables' },
  getTableCapacityPerformance: { running: 'Comparing table sizes', done: 'Compared table sizes', error: 'Failed table sizes' },
  getRevenuePerTableHour: { running: 'Calculating RevPASH', done: 'Calculated RevPASH', error: 'Failed RevPASH' },
  getTableOperationsInsights: { running: 'Analyzing floor insights', done: 'Analyzed floor insights', error: 'Failed floor insights' },
  searchRestaurantKnowledge: { running: 'Checking restaurant config', done: 'Checked restaurant config', error: 'Failed config check' },
  getRestaurantSettings: { running: 'Loading restaurant settings', done: 'Loaded restaurant settings', error: 'Failed loading settings' },
  updateRestaurantSettings: { running: 'Updating restaurant settings', done: 'Updated restaurant settings', error: 'Cancelled settings update' },
  getHolidays: { running: 'Checking public holidays', done: 'Checked public holidays', error: 'Failed holiday check' },
  getWeather: { running: 'Checking local weather', done: 'Checked local weather', error: 'Failed weather check' },
  getLoyaltyOverview: { running: 'Checking loyalty overview', done: 'Checked loyalty overview', error: 'Failed loyalty overview' },
  listLoyaltyCustomers: { running: 'Looking up loyalty members', done: 'Looked up loyalty members', error: 'Failed loyalty members' },
  listLoyaltyRewards: { running: 'Looking up loyalty rewards', done: 'Looked up loyalty rewards', error: 'Failed loyalty rewards' },
  listLoyaltyTransactions: { running: 'Checking loyalty points log', done: 'Checked loyalty points log', error: 'Failed loyalty log' },
  adjustLoyaltyPoints: { running: 'Adjusting loyalty points', done: 'Adjusted loyalty points', error: 'Cancelled points adjustment' },
  createLoyaltyReward: { running: 'Creating loyalty reward', done: 'Created loyalty reward', error: 'Cancelled reward creation' },
  deleteLoyaltyReward: { running: 'Deleting loyalty reward', done: 'Deleted loyalty reward', error: 'Cancelled reward deletion' },
  updateLoyaltySettings: { running: 'Updating loyalty settings', done: 'Updated loyalty settings', error: 'Cancelled loyalty settings' },
};

export interface TimelineStep {
  id: string;
  label: string;
  status: 'running' | 'done' | 'approval' | 'error';
  rightText: string;
}

export function StepTimeline({
  parts,
  customSteps,
  isActiveStreaming = false,
  isSubmittedOnly = false,
  primaryColor = '#059669',
}: {
  parts?: UIMessagePart<UIDataTypes, UITools>[];
  customSteps?: TimelineStep[];
  isActiveStreaming?: boolean;
  isSubmittedOnly?: boolean;
  primaryColor?: string;
}) {
  const [expanded, setExpanded] = useState(true);

  const steps: TimelineStep[] = [
    {
      id: 'understand',
      label: 'Understood your request',
      status: isSubmittedOnly ? 'running' : 'done',
      rightText: isSubmittedOnly ? 'Working' : 'Ready',
    },
    {
      id: 'permissions',
      label: 'Reviewed your restaurant permissions',
      status: isSubmittedOnly ? 'running' : 'done',
      rightText: isSubmittedOnly ? 'Checking' : 'Ready',
    },
  ];

  if (customSteps && customSteps.length > 0) {
    steps.push(...customSteps);
  }

  if (parts) {
    for (const part of parts) {
      if (part.type === 'data-status' && 'data' in part && part.data && typeof part.data === 'object') {
        const d = part.data as { label?: string; status?: TimelineStep['status']; rightText?: string };
        const stepId = ('id' in part && typeof part.id === 'string' && part.id) || 'data-status';
        const nextStep: TimelineStep = {
          id: stepId,
          label: d.label || 'Choosing tools',
          status: d.status || 'running',
          rightText: d.rightText || (d.status === 'done' ? 'Ready' : 'Working'),
        };
        const existingIdx = steps.findIndex((s) => s.id === stepId);
        if (existingIdx >= 0) {
          steps[existingIdx] = nextStep;
        } else {
          steps.push(nextStep);
        }
        continue;
      }
      if (!isToolUIPart(part)) continue;
      const toolName = getToolName(part);
      const copy = STEP_LABELS[toolName] || {
        running: `Running ${toolName}`,
        done: `Completed ${toolName}`,
        error: `Failed ${toolName}`,
      };
      const state = part.state;
      const rawInput = (part as { input?: Record<string, unknown> }).input;
      const bulkLen = Array.isArray(rawInput?.items)
        ? rawInput.items.length
        : Array.isArray(rawInput?.names)
        ? rawInput.names.length
        : Array.isArray(rawInput?.product_names_or_ids)
        ? rawInput.product_names_or_ids.length
        : Array.isArray(rawInput?.category_names_or_ids)
        ? rawInput.category_names_or_ids.length
        : Array.isArray(rawInput?.ordered_categories)
        ? rawInput.ordered_categories.length
        : Array.isArray(rawInput?.ordered_items)
        ? rawInput.ordered_items.length
        : Array.isArray(rawInput?.transaction_ids)
        ? rawInput.transaction_ids.length
        : 0;
      const bulkSuffix = bulkLen > 1 ? ` (${bulkLen} entries)` : '';

      if (state === 'input-streaming' || state === 'input-available') {
        steps.push({
          id: part.toolCallId,
          label: `${copy.running}${bulkSuffix}`,
          status: 'running',
          rightText: 'Running',
        });
      } else if (state === 'approval-requested') {
        steps.push({
          id: part.toolCallId,
          label: `${copy.running}${bulkSuffix}`,
          status: 'approval',
          rightText: bulkLen > 1 ? 'Approve All' : 'Approval',
        });
      } else if (state === 'approval-responded') {
        const approved = (part as { approval?: { approved?: boolean } }).approval?.approved !== false;
        steps.push({
          id: part.toolCallId,
          label: `${copy.running}${bulkSuffix}`,
          status: 'running',
          rightText: approved ? 'Executing' : 'Cancelling',
        });
      } else if (state === 'output-error' || state === 'output-denied') {
        steps.push({
          id: part.toolCallId,
          label: `${copy.error}${bulkSuffix}`,
          status: 'error',
          rightText: state === 'output-denied' ? 'Cancelled' : 'Error',
        });
      } else {
        steps.push({
          id: part.toolCallId,
          label: `${copy.done}${bulkSuffix}`,
          status: 'done',
          rightText: 'Ready',
        });
      }
    }
  }

  const completedCount = steps.filter((s) => s.status === 'done').length;
  const totalCount = steps.length;
  const anyRunning = isSubmittedOnly || isActiveStreaming || steps.some((s) => s.status === 'running');
  const waitingApproval = steps.some((s) => s.status === 'approval');

  const titleText = waitingApproval
    ? 'Waiting for approval'
    : anyRunning
    ? 'Thinking'
    : 'Done';

  return (
    <div style={{ marginBottom: '10px', width: '100%' }}>
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        style={{
          width: '100%',
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: '8px',
          background: 'transparent',
          border: 'none',
          padding: '2px 0',
          cursor: 'pointer',
          textAlign: 'left',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
          <Sparkles
            size={15}
            color={primaryColor}
            style={{ marginTop: '2px', flexShrink: 0 }}
          />
          <div>
            <div style={{ fontSize: '13px', fontWeight: 700, color: '#0F172A', lineHeight: 1.3 }}>
              {titleText}
            </div>
            <div style={{ fontSize: '12px', color: '#64748B', marginTop: '1px' }}>
              {completedCount} of {totalCount} steps completed
            </div>
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
            fontSize: '11.5px',
            fontWeight: 600,
            color: '#64748B',
            marginTop: '2px',
          }}
        >
          <span>
            {completedCount}/{totalCount}
          </span>
          {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
        </div>
      </button>

      {expanded && (
        <div
          style={{
            marginTop: '8px',
            marginLeft: '7px',
            paddingLeft: '14px',
            borderLeft: '1.5px solid #E2E8F0',
            display: 'flex',
            flexDirection: 'column',
            gap: '7px',
          }}
        >
          {steps.map((step) => (
            <div
              key={step.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '10px',
                fontSize: '12px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '7px', minWidth: 0 }}>
                {step.status === 'running' ? (
                  <Loader2
                    size={12}
                    color={primaryColor}
                    style={{ animation: 'spin 0.9s linear infinite', flexShrink: 0 }}
                  />
                ) : step.status === 'approval' ? (
                  <AlertTriangle size={12} color="#D97706" style={{ flexShrink: 0 }} />
                ) : step.status === 'error' ? (
                  <XCircle size={12} color="#DC2626" style={{ flexShrink: 0 }} />
                ) : (
                  <Check size={12} color="#64748B" style={{ flexShrink: 0 }} />
                )}
                <span
                  style={{
                    color: step.status === 'running' ? '#0F172A' : '#64748B',
                    fontWeight: step.status === 'running' ? 600 : 500,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {step.label}
                </span>
              </div>

              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 600,
                  color:
                    step.status === 'running'
                      ? primaryColor
                      : step.status === 'approval'
                      ? '#D97706'
                      : step.status === 'error'
                      ? '#DC2626'
                      : '#94A3B8',
                  flexShrink: 0,
                }}
              >
                {step.rightText}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

