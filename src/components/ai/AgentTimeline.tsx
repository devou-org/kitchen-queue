'use client';

import React, { useState } from 'react';
import { Check, Loader2, AlertCircle, Circle, ChevronDown, ChevronUp, Sparkles } from 'lucide-react';

export interface AgentStepItem {
  id: string;
  label: string;
  status: 'pending' | 'running' | 'completed' | 'error';
  detail?: string;
}

export function AgentTimeline({
  steps,
  primaryColor = '#059669',
  collapsible = true,
}: {
  steps: AgentStepItem[];
  primaryColor?: string;
  collapsible?: boolean;
}) {
  const isStillRunning = steps.some((s) => s.status === 'running');
  const [userExpanded, setUserExpanded] = useState<boolean | null>(null);

  if (!steps || steps.length === 0) return null;

  const completedCount = steps.filter((s) => s.status === 'completed').length;
  const totalCount = steps.length;
  const currentRunning = steps.find((s) => s.status === 'running');
  const hasError = steps.some((s) => s.status === 'error');

  // Auto-expanded while running; auto-collapsed once done unless toggled
  const isExpanded = userExpanded !== null ? userExpanded : isStillRunning || !collapsible;

  return (
    <div style={{ marginBottom: '8px', width: '100%' }}>
      {/* Header Row */}
      <button
        type="button"
        onClick={() => setUserExpanded(!isExpanded)}
        style={{
          width: '100%',
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: '10px',
          background: 'none',
          border: 'none',
          padding: '2px 0',
          cursor: 'pointer',
          textAlign: 'left',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', minWidth: 0 }}>
          <Sparkles
            size={14}
            color={isStillRunning ? '#475569' : hasError ? '#DC2626' : primaryColor}
            style={{ marginTop: '2px', flexShrink: 0 }}
          />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#0F172A', lineHeight: 1.3 }}>
              {isStillRunning ? 'Working on it' : hasError ? 'Completed with issues' : 'Done'}
            </div>
            <div
              style={{
                fontSize: '11.5px',
                color: '#64748B',
                marginTop: '1px',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {isStillRunning && currentRunning
                ? `${currentRunning.label}...`
                : `${completedCount} of ${totalCount} steps completed`}
            </div>
          </div>
        </div>

        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            fontSize: '11.5px',
            fontWeight: 600,
            color: '#64748B',
            flexShrink: 0,
            marginTop: '2px',
          }}
        >
          <span>
            {completedCount}/{totalCount}
          </span>
          {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
        </div>
      </button>

      {/* Expandable Step List */}
      {isExpanded && (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            paddingLeft: '12px',
            marginLeft: '6px',
            marginTop: '8px',
            borderLeft: '1.5px solid #E2E8F0',
          }}
        >
          {steps.map((step) => {
            const isDone = step.status === 'completed';
            const isRunning = step.status === 'running';
            const isError = step.status === 'error';

            const rightLabel = isDone
              ? 'Ready'
              : isRunning
              ? 'Now'
              : isError
              ? 'Failed'
              : 'Pending';

            return (
              <div
                key={step.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                  fontSize: '12px',
                  lineHeight: 1.4,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                  <span
                    style={{
                      width: '14px',
                      height: '14px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    {isDone && <Check size={12} color="#64748B" strokeWidth={2.2} />}
                    {isRunning && <Loader2 size={12} className="animate-spin" color="#334155" />}
                    {isError && <AlertCircle size={12} color="#DC2626" />}
                    {step.status === 'pending' && <Circle size={6} color="#CBD5E1" />}
                  </span>
                  <span
                    style={{
                      color: isError ? '#DC2626' : isRunning ? '#0F172A' : '#64748B',
                      fontWeight: isRunning ? 600 : 400,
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
                    fontWeight: isRunning ? 600 : 500,
                    color: isError ? '#DC2626' : isRunning ? '#334155' : '#94A3B8',
                    flexShrink: 0,
                  }}
                >
                  {rightLabel}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
