'use client';

import React, { useState, useEffect } from 'react';
import { AlertTriangle, CheckCircle2, XCircle, Loader2, ShieldAlert } from 'lucide-react';
import type { PendingConfirmationPreview } from '@/modules/ai/security/ai-confirmation.service';

export interface PendingConfirmationData {
  action_id: string;
  action_type: 'CREATE' | 'UPDATE' | 'DELETE';
  preview: PendingConfirmationPreview;
  status?: ConfirmationCardStatus;
  resolved_message?: string;
}

export type ConfirmationCardStatus = 'PENDING' | 'EXECUTED' | 'CANCELLED' | 'ERROR';

export function ActionConfirmationCard({
  confirmation,
  slug,
  primaryColor = '#059669',
  externalStatus,
  externalFeedback,
  onResolved,
}: {
  confirmation: PendingConfirmationData;
  slug?: string;
  primaryColor?: string;
  externalStatus?: ConfirmationCardStatus;
  externalFeedback?: string;
  onResolved?: (status: 'EXECUTED' | 'CANCELLED' | 'ERROR', message: string) => void;
}) {
  const initialStatus: ConfirmationCardStatus = externalStatus || confirmation.status || 'PENDING';
  const initialFeedback =
    externalFeedback ||
    confirmation.resolved_message ||
    (initialStatus === 'EXECUTED'
      ? `${confirmation.preview.title} completed successfully.`
      : initialStatus === 'CANCELLED'
      ? `${confirmation.preview.title} was cancelled.`
      : '');
  const [status, setStatus] = useState<ConfirmationCardStatus>(initialStatus);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string>(initialFeedback);

  useEffect(() => {
    if (externalStatus) {
      setStatus(externalStatus);
    }
    if (externalFeedback !== undefined) {
      setFeedback(externalFeedback);
    }
  }, [externalStatus, externalFeedback]);

  const isDelete = confirmation.action_type === 'DELETE';

  const handleDecision = async (decision: 'confirm' | 'cancel') => {
    setSubmitting(true);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (slug) headers['x-restaurant-slug'] = slug;

      const res = await fetch('/api/ai/confirm', {
        method: 'POST',
        headers,
        body: JSON.stringify({ actionId: confirmation.action_id, decision }),
      });
      const json = await res.json();

      if (res.ok && json.success) {
        const next = json.status === 'CANCELLED' ? 'CANCELLED' : 'EXECUTED';
        setStatus(next);
        setFeedback(json.message);
        onResolved?.(next, json.message);
      } else {
        setStatus('ERROR');
        const errMsg = json.error || 'Failed to process confirmation.';
        setFeedback(errMsg);
        onResolved?.('ERROR', errMsg);
      }
    } catch {
      setStatus('ERROR');
      const errMsg = 'Network error while confirming operation.';
      setFeedback(errMsg);
      onResolved?.('ERROR', errMsg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      style={{
        marginTop: '10px',
        padding: '14px',
        borderRadius: '12px',
        border: isDelete ? '1.5px solid #FECACA' : '1px solid #CBD5E1',
        background: isDelete ? '#FEF2F2' : '#FFFFFF',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
        {isDelete ? (
          <ShieldAlert size={16} color="#DC2626" />
        ) : (
          <AlertTriangle size={16} color="#D97706" />
        )}
        <span style={{ fontSize: '13px', fontWeight: 800, color: isDelete ? '#991B1B' : '#0F172A' }}>
          {confirmation.preview.title}
        </span>
      </div>

      {confirmation.preview.description && (
        <p style={{ fontSize: '12.5px', color: '#334155', margin: '0 0 8px 0' }}>
          {confirmation.preview.description}
        </p>
      )}

      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '6px',
          padding: '10px',
          borderRadius: '8px',
          background: '#FFFFFF',
          border: '1px solid #E2E8F0',
          marginBottom: '10px',
        }}
      >
        {confirmation.preview.fields.map((f, i) => (
          <div key={i} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', gap: '8px' }}>
            <span style={{ color: '#64748B', fontWeight: 600 }}>{f.label}</span>
            {f.current !== undefined && f.proposed !== undefined ? (
              <span style={{ fontWeight: 700, color: '#0F172A' }}>
                <span style={{ color: '#94A3B8', textDecoration: 'line-through', marginRight: '6px' }}>
                  {f.current}
                </span>
                → <span style={{ color: primaryColor }}>{f.proposed}</span>
              </span>
            ) : (
              <span style={{ fontWeight: 700, color: '#0F172A' }}>{f.value}</span>
            )}
          </div>
        ))}
      </div>

      {confirmation.preview.consequences && (
        <p style={{ fontSize: '11.5px', color: '#991B1B', margin: '0 0 10px 0', lineHeight: 1.45 }}>
          {confirmation.preview.consequences}
        </p>
      )}

      {status === 'PENDING' ? (
        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            type="button"
            disabled={submitting}
            onClick={() => handleDecision('confirm')}
            style={{
              padding: '7px 14px',
              borderRadius: '8px',
              border: 'none',
              background: isDelete ? '#DC2626' : primaryColor,
              color: '#FFFFFF',
              fontSize: '12px',
              fontWeight: 700,
              cursor: submitting ? 'not-allowed' : 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            {submitting && <Loader2 size={12} className="animate-spin" />}
            <span>
              {isDelete
                ? 'Confirm Delete'
                : confirmation.action_type === 'CREATE'
                ? 'Confirm & Create'
                : 'Confirm Update'}
            </span>
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => handleDecision('cancel')}
            style={{
              padding: '7px 14px',
              borderRadius: '8px',
              border: '1px solid #CBD5E1',
              background: '#FFFFFF',
              color: '#475569',
              fontSize: '12px',
              fontWeight: 600,
              cursor: submitting ? 'not-allowed' : 'pointer',
            }}
          >
            Cancel
          </button>
        </div>
      ) : (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            fontSize: '12px',
            fontWeight: 700,
            color: status === 'EXECUTED' ? '#059669' : status === 'CANCELLED' ? '#64748B' : '#DC2626',
          }}
        >
          {status === 'EXECUTED' ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
          <span>{feedback}</span>
        </div>
      )}
    </div>
  );
}

export function ConfirmationCardList({
  confirmations,
  slug,
  primaryColor = '#059669',
}: {
  confirmations: PendingConfirmationData[];
  slug?: string;
  primaryColor?: string;
}) {
  const [states, setStates] = useState<Record<string, { status: ConfirmationCardStatus; feedback: string }>>({});
  const [bulkBusy, setBulkBusy] = useState(false);

  const pendingConfirmations = confirmations.filter(
    (c) => (states[c.action_id]?.status || c.status || 'PENDING') === 'PENDING'
  );
  const hasDelete = pendingConfirmations.some((c) => c.action_type === 'DELETE');

  const handleBulkDecision = async (decision: 'confirm' | 'cancel') => {
    if (pendingConfirmations.length === 0 || bulkBusy) return;
    setBulkBusy(true);

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (slug) headers['x-restaurant-slug'] = slug;

    try {
      const results = await Promise.all(
        pendingConfirmations.map(async (conf) => {
          try {
            const res = await fetch('/api/ai/confirm', {
              method: 'POST',
              headers,
              body: JSON.stringify({ actionId: conf.action_id, decision }),
            });
            const json = await res.json();
            if (res.ok && json.success) {
              const next: ConfirmationCardStatus = json.status === 'CANCELLED' ? 'CANCELLED' : 'EXECUTED';
              return { id: conf.action_id, status: next, feedback: json.message };
            }
            return {
              id: conf.action_id,
              status: 'ERROR' as ConfirmationCardStatus,
              feedback: json.error || 'Failed to process confirmation.',
            };
          } catch {
            return {
              id: conf.action_id,
              status: 'ERROR' as ConfirmationCardStatus,
              feedback: 'Network error while confirming operation.',
            };
          }
        })
      );

      setStates((prev) => {
        const next = { ...prev };
        for (const r of results) {
          next[r.id] = { status: r.status, feedback: r.feedback };
        }
        return next;
      });
    } finally {
      setBulkBusy(false);
    }
  };

  return (
    <div>
      {confirmations.map((conf) => (
        <ActionConfirmationCard
          key={conf.action_id}
          confirmation={conf}
          slug={slug}
          primaryColor={primaryColor}
          externalStatus={states[conf.action_id]?.status}
          externalFeedback={states[conf.action_id]?.feedback}
          onResolved={(st, msg) =>
            setStates((prev) => ({ ...prev, [conf.action_id]: { status: st, feedback: msg } }))
          }
        />
      ))}

      {confirmations.length >= 2 && pendingConfirmations.length >= 2 && (
        <div
          style={{
            marginTop: '10px',
            padding: '10px 12px',
            borderRadius: '10px',
            border: '1px solid #E2E8F0',
            background: '#F8FAFC',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            flexWrap: 'wrap',
          }}
        >
          <span style={{ fontSize: '12px', fontWeight: 700, color: '#334155' }}>
            Bulk Action ({pendingConfirmations.length} pending)
          </span>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => handleBulkDecision('confirm')}
              style={{
                padding: '7px 14px',
                borderRadius: '8px',
                border: 'none',
                background: hasDelete ? '#DC2626' : primaryColor,
                color: '#FFFFFF',
                fontSize: '12px',
                fontWeight: 700,
                cursor: bulkBusy ? 'not-allowed' : 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              {bulkBusy && <Loader2 size={12} className="animate-spin" />}
              <span>Confirm All ({pendingConfirmations.length})</span>
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => handleBulkDecision('cancel')}
              style={{
                padding: '7px 14px',
                borderRadius: '8px',
                border: '1px solid #CBD5E1',
                background: '#FFFFFF',
                color: '#475569',
                fontSize: '12px',
                fontWeight: 600,
                cursor: bulkBusy ? 'not-allowed' : 'pointer',
              }}
            >
              Cancel All
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

