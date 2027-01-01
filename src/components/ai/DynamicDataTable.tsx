'use client';

import React, { useState, useMemo } from 'react';
import { ArrowUpDown, Search, ChevronLeft, ChevronRight } from 'lucide-react';

export interface AITableColumn {
  key: string;
  label: string;
  format?: 'text' | 'currency' | 'number' | 'percent' | 'date' | 'badge';
  align?: 'left' | 'right' | 'center';
}

function formatCell(val: any, format?: AITableColumn['format']) {
  if (val === null || val === undefined || val === '') return '—';
  switch (format) {
    case 'currency':
      return `₹${Number(val).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
    case 'number':
      return Number(val).toLocaleString('en-IN');
    case 'percent':
      return `${Number(val).toFixed(1)}%`;
    case 'date': {
      const raw = String(val).split('T')[0].trim();
      const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
      if (isoMatch) {
        return `${isoMatch[3]}-${isoMatch[2]}-${isoMatch[1]}`;
      }
      const parsed = new Date(val);
      if (!Number.isNaN(parsed.getTime())) {
        const dd = String(parsed.getDate()).padStart(2, '0');
        const mm = String(parsed.getMonth() + 1).padStart(2, '0');
        const yyyy = parsed.getFullYear();
        return `${dd}-${mm}-${yyyy}`;
      }
      return raw;
    }
    default:
      return String(val);
  }
}

export function DynamicDataTable({
  title,
  columns,
  rows,
  pageSize = 6,
}: {
  title: string;
  columns: AITableColumn[];
  rows: Record<string, any>[];
  pageSize?: number;
}) {
  const [filter, setFilter] = useState('');
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortAsc, setSortAsc] = useState(true);
  const [page, setPage] = useState(1);

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const base = q
      ? rows.filter((r) =>
          columns.some((c) => String(r[c.key] ?? '').toLowerCase().includes(q))
        )
      : rows;

    if (!sortKey) return base;
    return [...base].sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      if (typeof av === 'number' && typeof bv === 'number') {
        return sortAsc ? av - bv : bv - av;
      }
      return sortAsc
        ? String(av ?? '').localeCompare(String(bv ?? ''))
        : String(bv ?? '').localeCompare(String(av ?? ''));
    });
  }, [rows, columns, filter, sortKey, sortAsc]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paged = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const handleSort = (key: string) => {
    if (sortKey === key) setSortAsc(!sortAsc);
    else {
      setSortKey(key);
      setSortAsc(true);
    }
  };

  return (
    <div
      style={{
        marginTop: '10px',
        borderRadius: '12px',
        border: '1px solid #E2E8F0',
        background: '#FFFFFF',
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          padding: '10px 12px',
          borderBottom: '1px solid #F1F5F9',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          flexWrap: 'wrap',
        }}
      >
        <span style={{ fontSize: '12px', fontWeight: 700, color: '#0F172A' }}>{title}</span>
        {rows.length > 4 && (
          <div style={{ position: 'relative' }}>
            <Search size={12} style={{ position: 'absolute', left: '8px', top: '50%', transform: 'translateY(-50%)', color: '#94A3B8' }} />
            <input
              type="text"
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value);
                setPage(1);
              }}
              placeholder="Filter..."
              style={{
                height: '26px',
                padding: '0 8px 0 24px',
                borderRadius: '6px',
                border: '1px solid #E2E8F0',
                fontSize: '11.5px',
                outline: 'none',
                width: '130px',
              }}
            />
          </div>
        )}
      </div>

      {paged.length === 0 ? (
        <div style={{ padding: '20px', textAlign: 'center', fontSize: '12px', color: '#94A3B8' }}>
          No matching records found.
        </div>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
            <thead>
              <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0' }}>
                {columns.map((col) => (
                  <th
                    key={col.key}
                    onClick={() => handleSort(col.key)}
                    style={{
                      padding: '8px 10px',
                      textAlign: col.align || 'left',
                      fontWeight: 700,
                      fontSize: '11px',
                      color: '#64748B',
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                      {col.label}
                      <ArrowUpDown size={10} />
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {paged.map((row, idx) => (
                <tr key={idx} style={{ borderBottom: '1px solid #F1F5F9' }}>
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      style={{
                        padding: '8px 10px',
                        textAlign: col.align || 'left',
                        color: '#1E293B',
                        fontWeight: col.format === 'currency' ? 600 : 400,
                      }}
                    >
                      {col.format === 'badge' ? (
                        <span
                          style={{
                            fontSize: '10px',
                            fontWeight: 700,
                            padding: '2px 7px',
                            borderRadius: '9999px',
                            background: '#F1F5F9',
                            color: '#334155',
                          }}
                        >
                          {String(row[col.key] ?? '—')}
                        </span>
                      ) : (
                        formatCell(row[col.key], col.format)
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {totalPages > 1 && (
        <div
          style={{
            padding: '6px 12px',
            borderTop: '1px solid #F1F5F9',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: '11px',
            color: '#64748B',
          }}
        >
          <span>
            Page {safePage} of {totalPages}
          </span>
          <div style={{ display: 'flex', gap: '4px' }}>
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              style={{
                padding: '3px 6px',
                borderRadius: '5px',
                border: '1px solid #E2E8F0',
                background: '#FFFFFF',
                cursor: safePage <= 1 ? 'not-allowed' : 'pointer',
              }}
            >
              <ChevronLeft size={12} />
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              style={{
                padding: '3px 6px',
                borderRadius: '5px',
                border: '1px solid #E2E8F0',
                background: '#FFFFFF',
                cursor: safePage >= totalPages ? 'not-allowed' : 'pointer',
              }}
            >
              <ChevronRight size={12} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

