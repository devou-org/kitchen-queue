'use client';

import React from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from 'recharts';

const PIE_COLORS = ['#059669', '#3B82F6', '#F59E0B', '#8B5CF6', '#EC4899'];

export function AIAnalyticsChart({
  chartType,
  title,
  xKey,
  yKey,
  yLabel,
  data,
  primaryColor = '#059669',
}: {
  chartType: 'bar' | 'line' | 'pie';
  title: string;
  xKey: string;
  yKey: string;
  yLabel?: string;
  data: Record<string, any>[];
  primaryColor?: string;
}) {
  if (!data || data.length === 0) return null;

  return (
    <div
      style={{
        marginTop: '10px',
        padding: '12px',
        borderRadius: '12px',
        border: '1px solid #E2E8F0',
        background: '#FFFFFF',
      }}
    >
      <div style={{ fontSize: '12px', fontWeight: 700, color: '#0F172A', marginBottom: '10px' }}>
        {title}
      </div>
      <div style={{ width: '100%', height: 190 }}>
        <ResponsiveContainer width="100%" height={190}>
          {chartType === 'pie' ? (
            <PieChart>
              <Pie data={data} dataKey={yKey} nameKey={xKey} innerRadius={40} outerRadius={70} paddingAngle={3}>
                {data.map((_, idx) => (
                  <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                ))}
              </Pie>
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: '11px' }} />
            </PieChart>
          ) : chartType === 'line' ? (
            <LineChart data={data} margin={{ top: 5, right: 10, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" />
              <XAxis dataKey={xKey} tick={{ fontSize: 10, fill: '#64748B' }} />
              <YAxis tick={{ fontSize: 10, fill: '#64748B' }} />
              <Tooltip />
              <Line type="monotone" dataKey={yKey} name={yLabel || yKey} stroke={primaryColor} strokeWidth={2} dot={{ r: 3 }} />
            </LineChart>
          ) : (
            <BarChart data={data} margin={{ top: 5, right: 10, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" />
              <XAxis dataKey={xKey} tick={{ fontSize: 10, fill: '#64748B' }} />
              <YAxis tick={{ fontSize: 10, fill: '#64748B' }} />
              <Tooltip />
              <Bar dataKey={yKey} name={yLabel || yKey} fill={primaryColor} radius={[5, 5, 0, 0]} />
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>
  );
}

