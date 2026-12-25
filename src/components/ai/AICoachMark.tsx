'use client';

import React, { useEffect, useId, useState, useSyncExternalStore } from 'react';
import { Check, Sparkles, X, ArrowRight } from 'lucide-react';

const subscribeNoop = () => () => {};

const COACH_MARK_VERSION = 'qdine_ai_coach_mark_v1';

export const AI_COACH_MARK_CONTENT = {
  title: 'Meet your AI assistant',
  points: [
    'Check sales trends, peak hours, and top items',
    'Track kitchen timing, tables, inventory, and expenses',
    'Edit menu, recipes, or stock with your approval',
  ],
  exampleQuestion: 'What are our top 5 best selling items this week?',
  tryButton: 'Try it',
  dismissButton: 'Got it',
} as const;

export function getAICoachMarkStorageKey(userIdentifier?: string | number | null): string {
  const suffix = userIdentifier ? String(userIdentifier).trim() : '';
  return suffix ? `${COACH_MARK_VERSION}:${suffix}` : COACH_MARK_VERSION;
}

export function readCoachMarkSeen(storageKey: string): boolean {
  try {
    if (typeof window === 'undefined') return true;
    return window.localStorage.getItem(storageKey) === '1';
  } catch {
    return false;
  }
}

export function persistCoachMarkSeen(storageKey: string): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(storageKey, '1');
    }
  } catch {
    // Ignore storage quota / privacy mode failures
  }
}

interface AICoachMarkProps {
  enabled: boolean;
  isWidgetOpen: boolean;
  anchorRef: React.RefObject<HTMLElement | null>;
  userIdentifier?: string | number | null;
  primaryColor?: string;
  onTryIt: (examplePrompt?: string) => void;
  onDismiss: () => void;
}

export function AICoachMark({
  enabled,
  isWidgetOpen,
  anchorRef,
  userIdentifier,
  primaryColor = '#059669',
  onTryIt,
  onDismiss,
}: AICoachMarkProps) {
  const titleId = useId();
  const descId = useId();
  const storageKey = getAICoachMarkStorageKey(userIdentifier);
  const isClient = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false
  );

  const [dismissedForKey, setDismissedForKey] = useState<string | null>(null);
  const [coords, setCoords] = useState<{
    isMobile: boolean;
    top: number;
    left: number;
    arrowTop: number;
  }>({
    isMobile: false,
    top: 240,
    left: 212,
    arrowTop: 24,
  });

  const visible =
    isClient &&
    enabled &&
    !isWidgetOpen &&
    dismissedForKey !== storageKey &&
    !readCoachMarkSeen(storageKey);

  // Persist seen state if widget opens while coach mark is enabled
  useEffect(() => {
    if (enabled && isWidgetOpen) {
      persistCoachMarkSeen(storageKey);
    }
  }, [enabled, isWidgetOpen, storageKey]);

  const handleClose = () => {
    persistCoachMarkSeen(storageKey);
    setDismissedForKey(storageKey);
    onDismiss();
    anchorRef.current?.focus();
  };

  // Close with Escape without blocking rest of page
  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        persistCoachMarkSeen(storageKey);
        setDismissedForKey(storageKey);
        onDismiss();
        anchorRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [visible, storageKey, onDismiss, anchorRef]);

  // Keep coach mark anchored to the "Ask AI" button on desktop and inside viewport on mobile
  useEffect(() => {
    if (!visible) return;

    const updatePosition = () => {
      if (typeof window === 'undefined') return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const isMobile = vw < 769;

      if (isMobile || !anchorRef.current) {
        setCoords({ isMobile: true, top: 0, left: 0, arrowTop: 0 });
        return;
      }

      const rect = anchorRef.current.getBoundingClientRect();
      // If anchor is hidden off-screen, fall back to mobile layout
      if (rect.width === 0 || rect.right <= 0) {
        setCoords({ isMobile: true, top: 0, left: 0, arrowTop: 0 });
        return;
      }

      const cardWidth = Math.min(320, vw - 32);
      const estimatedHeight = 290;
      const left = Math.min(rect.right + 12, vw - cardWidth - 16);
      const idealTop = rect.top - 24;
      const top = Math.max(12, Math.min(idealTop, vh - estimatedHeight - 12));
      const buttonCenterY = rect.top + rect.height / 2;
      const arrowTop = Math.max(18, Math.min(buttonCenterY - top - 7, estimatedHeight - 28));

      setCoords({ isMobile: false, top, left, arrowTop });
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [visible, anchorRef]);

  if (!visible) return null;

  const handleTry = (prompt?: string) => {
    persistCoachMarkSeen(storageKey);
    setDismissedForKey(storageKey);
    onTryIt(prompt);
  };

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      aria-describedby={descId}
      style={
        coords.isMobile
          ? {
              position: 'fixed',
              left: '12px',
              right: '12px',
              bottom: '16px',
              maxWidth: 'calc(100vw - 24px)',
              zIndex: 60,
              background: '#FFFFFF',
              border: '1px solid #E2E8F0',
              borderRadius: '16px',
              padding: '14px 16px',
              boxShadow: '0 16px 40px rgba(15, 23, 42, 0.16)',
              color: '#0F172A',
            }
          : {
              position: 'fixed',
              top: `${coords.top}px`,
              left: `${coords.left}px`,
              width: '320px',
              maxWidth: 'calc(100vw - 32px)',
              zIndex: 60,
              background: '#FFFFFF',
              border: '1px solid #E2E8F0',
              borderRadius: '16px',
              padding: '14px 16px',
              boxShadow: '0 16px 40px rgba(15, 23, 42, 0.16)',
              color: '#0F172A',
            }
      }
    >
      {/* Left-pointing caret arrow anchored to the sidebar "Ask AI" button on desktop */}
      {!coords.isMobile && (
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            left: '-7px',
            top: `${coords.arrowTop}px`,
            width: '12px',
            height: '12px',
            background: '#FFFFFF',
            borderLeft: '1px solid #E2E8F0',
            borderBottom: '1px solid #E2E8F0',
            transform: 'rotate(45deg)',
          }}
        />
      )}

      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: '10px',
          marginBottom: '10px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span
            aria-hidden="true"
            style={{
              width: '26px',
              height: '26px',
              borderRadius: '8px',
              background: `${primaryColor}18`,
              color: primaryColor,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Sparkles size={14} />
          </span>
          <h3
            id={titleId}
            style={{
              margin: 0,
              fontSize: '14px',
              fontWeight: 800,
              color: '#0F172A',
              letterSpacing: '-0.01em',
            }}
          >
            {AI_COACH_MARK_CONTENT.title}
          </h3>
        </div>

        <button
          type="button"
          onClick={handleClose}
          aria-label="Close AI assistant tip"
          style={{
            width: '26px',
            height: '26px',
            borderRadius: '8px',
            border: '1px solid #E2E8F0',
            background: '#F8FAFC',
            color: '#64748B',
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <X size={13} />
        </button>
      </div>

      <ul
        id={descId}
        style={{
          margin: '0 0 12px 0',
          padding: 0,
          listStyle: 'none',
          display: 'flex',
          flexDirection: 'column',
          gap: '7px',
        }}
      >
        {AI_COACH_MARK_CONTENT.points.map((point) => (
          <li
            key={point}
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: '7px',
              fontSize: '12.5px',
              color: '#334155',
              lineHeight: 1.4,
            }}
          >
            <Check
              size={14}
              aria-hidden="true"
              style={{ color: primaryColor, marginTop: '2px', flexShrink: 0 }}
            />
            <span>{point}</span>
          </li>
        ))}
      </ul>

      <button
        type="button"
        onClick={() => handleTry(AI_COACH_MARK_CONTENT.exampleQuestion)}
        style={{
          width: '100%',
          textAlign: 'left',
          padding: '8px 10px',
          marginBottom: '12px',
          borderRadius: '10px',
          border: '1px solid #E2E8F0',
          background: '#F8FAFC',
          color: '#0F172A',
          fontSize: '12px',
          fontWeight: 600,
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
        }}
      >
        <span>&ldquo;{AI_COACH_MARK_CONTENT.exampleQuestion}&rdquo;</span>
        <ArrowRight size={13} aria-hidden="true" style={{ color: primaryColor, flexShrink: 0 }} />
      </button>

      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <button
          type="button"
          onClick={() => handleTry()}
          style={{
            flex: 1,
            padding: '8px 12px',
            borderRadius: '9px',
            border: 'none',
            background: primaryColor,
            color: '#FFFFFF',
            fontSize: '12.5px',
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          {AI_COACH_MARK_CONTENT.tryButton}
        </button>
        <button
          type="button"
          onClick={handleClose}
          style={{
            padding: '8px 12px',
            borderRadius: '9px',
            border: '1px solid #E2E8F0',
            background: '#FFFFFF',
            color: '#475569',
            fontSize: '12.5px',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          {AI_COACH_MARK_CONTENT.dismissButton}
        </button>
      </div>
    </div>
  );
}

