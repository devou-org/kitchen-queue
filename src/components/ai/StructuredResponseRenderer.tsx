'use client';

import React from 'react';
import type { AIUIBlock } from '@/modules/ai/ui/ai-ui-builder';
import { DynamicDataTable } from './DynamicDataTable';
import { AIAnalyticsChart } from './AIAnalyticsChart';
import { SalesTrendChart } from './SalesTrendChart';

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderSafeFormattedLines(text: string): React.ReactNode {
  const lines = text.split('\n');
  return lines.map((line, i) => {
    const trimmed = line.trim();
    if (!trimmed) return <div key={i} style={{ height: '6px' }} />;

    const escaped = escapeHtml(trimmed)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/`([^`]+)`/g, '<code style="background:#F1F5F9;padding:1px 5px;border-radius:4px;font-size:12px;">$1</code>');

    if (trimmed.startsWith('### ')) {
      return (
        <h4
          key={i}
          style={{ fontSize: '13.5px', fontWeight: 800, margin: '8px 0 4px', color: '#0F172A' }}
          dangerouslySetInnerHTML={{ __html: escaped.replace(/^###\s+/, '') }}
        />
      );
    }
    if (trimmed.startsWith('## ')) {
      return (
        <h3
          key={i}
          style={{ fontSize: '14.5px', fontWeight: 800, margin: '10px 0 4px', color: '#0F172A' }}
          dangerouslySetInnerHTML={{ __html: escaped.replace(/^##\s+/, '') }}
        />
      );
    }
    if (/^[-*•]\s+/.test(trimmed)) {
      return (
        <div key={i} style={{ display: 'flex', gap: '6px', margin: '2px 0', paddingLeft: '4px' }}>
          <span>•</span>
          <span dangerouslySetInnerHTML={{ __html: escaped.replace(/^[-*•]\s+/, '') }} />
        </div>
      );
    }
    return <p key={i} style={{ margin: '3px 0', lineHeight: 1.5 }} dangerouslySetInnerHTML={{ __html: escaped }} />;
  });
}

export function StructuredResponseRenderer({
  content,
  uiBlocks,
  toolCalls,
  primaryColor = '#059669',
}: {
  content: string;
  uiBlocks?: AIUIBlock[];
  toolCalls?: any[];
  primaryColor?: string;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
      {content && <div style={{ fontSize: '13px', color: '#1E293B' }}>{renderSafeFormattedLines(content)}</div>}

      {uiBlocks &&
        uiBlocks.map((block, idx) => {
          if (block.type === 'kpis') {
            return (
              <div key={idx} style={{ marginTop: '8px' }}>
                {block.title && (
                  <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#64748B', marginBottom: '6px' }}>
                    {block.title}
                  </div>
                )}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))',
                    gap: '8px',
                  }}
                >
                  {block.items.map((kpi, kIdx) => (
                    <div
                      key={kIdx}
                      style={{
                        padding: '10px',
                        borderRadius: '10px',
                        background: '#F8FAFC',
                        border: '1px solid #E2E8F0',
                      }}
                    >
                      <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 600 }}>{kpi.label}</div>
                      <div
                        style={{
                          fontSize: '15px',
                          fontWeight: 800,
                          marginTop: '2px',
                          color:
                            kpi.tone === 'success'
                              ? '#059669'
                              : kpi.tone === 'warning'
                              ? '#D97706'
                              : kpi.tone === 'danger'
                              ? '#DC2626'
                              : '#0F172A',
                        }}
                      >
                        {kpi.value}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          }

          if (block.type === 'table') {
            return (
              <DynamicDataTable
                key={idx}
                title={block.title}
                columns={block.columns}
                rows={block.rows}
              />
            );
          }

          if (block.type === 'chart') {
            return (
              <AIAnalyticsChart
                key={idx}
                chartType={block.chartType}
                title={block.title}
                xKey={block.xKey}
                yKey={block.yKey}
                yLabel={block.yLabel}
                data={block.data}
                primaryColor={primaryColor}
              />
            );
          }

          return null;
        })}

      {/* Reuse existing SalesTrendChart for hourly/trend/comparison tool calls */}
      {toolCalls && toolCalls.length > 0 && (
        <SalesTrendChart toolCalls={toolCalls} primaryColor={primaryColor} />
      )}
    </div>
  );
}

