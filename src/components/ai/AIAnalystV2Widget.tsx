'use client';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useParams } from 'next/navigation';
import { useChat } from '@ai-sdk/react';
import {
  DefaultChatTransport,
  isToolUIPart,
  lastAssistantMessageIsCompleteWithApprovalResponses,
  type UIMessage,
} from 'ai';
import {
  Bot,
  Trash2,
  TrendingUp,
  ShoppingBag,
  Clock,
  AlertTriangle,
  Activity,
  Zap,
  X,
  Maximize2,
  Minimize2,
  Lock,
  ArrowUp,
  CheckCircle2,
  XCircle,
  Loader2,
  ShieldAlert,
} from 'lucide-react';
import { useRestaurant } from '@/hooks/useRestaurant';
import { AICreditProgressBar, AICreditData } from './AICreditProgressBar';
import { StructuredResponseRenderer } from './StructuredResponseRenderer';
import { buildUIBlocksFromToolCalls } from '@/modules/ai/ui/ai-ui-builder';

interface ChatSession {
  id: string;
  title: string;
  updated_at: string;
}

const QDINE_LOGO_URL = 'https://ik.imagekit.io/j2q8x5lu0/qdine/qdine-logo-rotated.png';

const QUICK_PROMPTS = [
  { label: 'Sales Summary', query: 'How much did we sell yesterday vs today?', icon: TrendingUp },
  { label: 'Top Products', query: 'What are our top 5 best selling items this week?', icon: ShoppingBag },
  { label: 'Peak Rush Hours', query: 'What time of day do we make the most sales?', icon: Clock },
  { label: 'Cancellations', query: 'Analyze our order cancellation rate and revenue lost.', icon: AlertTriangle },
  { label: 'Weekly Compare', query: 'Compare our sales performance between this week and last week.', icon: Activity },
  { label: 'Low Stock Alert', query: 'Which items are currently low in stock or out of stock?', icon: Zap },
];

function getToolNameFromPart(part: any): string {
  if (part.type === 'dynamic-tool') return String(part.toolName || 'tool');
  if (typeof part.type === 'string' && part.type.startsWith('tool-')) {
    return part.type.slice(5);
  }
  return 'tool';
}

export function AIAnalystV2Widget({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const { slug } = useParams();
  const slugStr = Array.isArray(slug) ? slug[0] : slug;
  const { restaurant } = useRestaurant();
  const primaryColor = restaurant?.primary_color || '#059669';

  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [isExpanded, setIsExpanded] = useState(false);
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [inputMessage, setInputMessage] = useState('');
  const [creditData, setCreditData] = useState<AICreditData | null>(null);
  const [loadingCredit, setLoadingCredit] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const activeSessionIdRef = useRef<string | null>(activeSessionId);
  useEffect(() => {
    activeSessionIdRef.current = activeSessionId;
  }, [activeSessionId]);

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: '/api/ai/v2/chat',
        headers: slugStr ? { 'x-restaurant-slug': slugStr } : undefined,
        body: () => ({
          sessionId: activeSessionIdRef.current || undefined,
        }),
        fetch: async (input, init) => {
          const res = await globalThis.fetch(input, init);
          const sid = res.headers.get('x-ai-session-id');
          if (sid && sid !== activeSessionIdRef.current) {
            setActiveSessionId(sid);
            fetchSessions(true);
          }
          return res;
        },
      }),
    [slugStr]
  );

  const {
    messages,
    setMessages,
    sendMessage,
    addToolApprovalResponse,
    status,
    error,
    stop,
  } = useChat({
    transport,
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses,
    onFinish: () => {
      fetchCreditData();
    },
  });

  const isLoading = status === 'submitted' || status === 'streaming';
  const isCreditsExhausted = Boolean(
    creditData && (creditData.remaining_credits <= 0 || creditData.used_credits >= creditData.allocated_credits)
  );

  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, status, isOpen]);

  useEffect(() => {
    if (slugStr && isOpen) {
      if (sessions.length === 0) fetchSessions();
      fetchCreditData();
    }
  }, [slugStr, isOpen]);

  const fetchCreditData = async () => {
    if (!slugStr) return;
    setLoadingCredit(true);
    try {
      const res = await fetch(`/api/ai/credits?slug=${slugStr}`, {
        headers: { 'x-restaurant-slug': slugStr },
      });
      const data = await res.json();
      if (data.success && data.data) {
        setCreditData(data.data);
      }
    } catch (err) {
      console.error('Failed to fetch AI credit data:', err);
    } finally {
      setLoadingCredit(false);
    }
  };

  const fetchSessions = async (skipAutoSelect = false) => {
    try {
      const headers: Record<string, string> = slugStr ? { 'x-restaurant-slug': slugStr } : {};
      const res = await fetch('/api/ai/v2/chat', { headers });
      const data = await res.json();
      if (data.success && data.sessions) {
        setSessions(data.sessions);
        if (!skipAutoSelect && data.sessions.length > 0 && !activeSessionIdRef.current) {
          setActiveSessionId(data.sessions[0].id);
          fetchMessages(data.sessions[0].id);
        }
      }
    } catch (err) {
      console.error('Failed to fetch AI sessions:', err);
    }
  };

  const fetchMessages = async (sessionId: string) => {
    try {
      const headers: Record<string, string> = slugStr ? { 'x-restaurant-slug': slugStr } : {};
      const res = await fetch(`/api/ai/v2/chat?sessionId=${sessionId}`, { headers });
      const data = await res.json();
      if (data.success && Array.isArray(data.messages)) {
        setMessages(data.messages as UIMessage[]);
      }
    } catch (err) {
      console.error('Failed to fetch AI messages:', err);
    }
  };

  const handleNewChat = () => {
    setActiveSessionId(null);
    setMessages([]);
  };

  const handleClearHistory = async () => {
    try {
      const headers: Record<string, string> = slugStr ? { 'x-restaurant-slug': slugStr } : {};
      await fetch('/api/ai/v2/chat', { method: 'DELETE', headers });
      setActiveSessionId(null);
      setMessages([]);
      setSessions([]);
    } catch (err) {
      console.error('Failed to clear history:', err);
    }
  };

  const handleSend = (textToSend?: string) => {
    const text = (textToSend ?? inputMessage).trim();
    if (!text || isLoading || isCreditsExhausted) return;
    setInputMessage('');
    sendMessage({ text });
  };

  return (
    <>
      {!isOpen && (
        <button
          onClick={() => setIsOpen(true)}
          className="ai-analyst-hover-btn"
          title="Ask Qdine AI Analyst"
          aria-label="Open Qdine AI Analyst"
          style={{
            position: 'fixed',
            bottom: '28px',
            right: '28px',
            zIndex: 9999,
            background: primaryColor,
            color: '#FFFFFF',
          }}
        >
          <Bot size={20} style={{ flexShrink: 0 }} />
          <span className="ai-analyst-label">AI Analyst</span>
        </button>
      )}

      {isOpen && (
        <div
          className={`ai-panel-backdrop ${isExpanded ? 'visible' : ''}`}
          onClick={() => isExpanded && setIsExpanded(false)}
        />
      )}

      {isOpen && (
        <div className={`ai-panel-wrap ${isExpanded ? 'expanded' : ''}`}>
          <div
            style={{
              width: '100%',
              height: '100%',
              background: '#FFFFFF',
              borderRadius: '18px',
              boxShadow: '0 20px 60px rgba(15, 23, 42, 0.22)',
              border: '1px solid #E2E8F0',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
            }}
          >
            {/* Header */}
            <div
              style={{
                padding: '12px 16px',
                borderBottom: '1px solid #E2E8F0',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                background: '#FFFFFF',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div
                  style={{
                    width: '30px',
                    height: '30px',
                    borderRadius: '50%',
                    border: '1px solid #E2E8F0',
                    overflow: 'hidden',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <img
                    src={QDINE_LOGO_URL}
                    alt="Qdine AI"
                    style={{ width: '100%', height: '100%', objectFit: 'cover', transform: 'scale(1.3)' }}
                  />
                </div>
                <div>
                  <div style={{ fontSize: '14px', fontWeight: 700, color: '#0F172A' }}>Qdine AI Analyst</div>
                  <div style={{ fontSize: '11px', color: '#64748B' }}>
                    {sessions.length > 0 && activeSessionId
                      ? sessions.find((s) => s.id === activeSessionId)?.title || 'Active chat'
                      : 'New conversation'}
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <button
                  onClick={handleNewChat}
                  title="New chat"
                  style={{
                    padding: '4px 8px',
                    fontSize: '11.5px',
                    fontWeight: 600,
                    borderRadius: '6px',
                    border: '1px solid #E2E8F0',
                    background: '#F8FAFC',
                    color: '#334155',
                    cursor: 'pointer',
                  }}
                >
                  + New
                </button>
                <button
                  onClick={handleClearHistory}
                  title="Clear chat history"
                  style={{
                    padding: '6px',
                    borderRadius: '6px',
                    border: 'none',
                    background: 'transparent',
                    color: '#64748B',
                    cursor: 'pointer',
                  }}
                >
                  <Trash2 size={15} />
                </button>
                <button
                  className="ai-expand-btn"
                  onClick={() => setIsExpanded((v) => !v)}
                  title={isExpanded ? 'Collapse' : 'Expand'}
                  style={{
                    padding: '6px',
                    borderRadius: '6px',
                    border: 'none',
                    background: 'transparent',
                    color: '#64748B',
                    cursor: 'pointer',
                  }}
                >
                  {isExpanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
                </button>
                <button
                  onClick={() => setIsOpen(false)}
                  title="Close"
                  style={{
                    padding: '6px',
                    borderRadius: '6px',
                    border: 'none',
                    background: 'transparent',
                    color: '#64748B',
                    cursor: 'pointer',
                  }}
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {/* Credit Bar */}
            {creditData && (
              <div style={{ padding: '6px 14px', borderBottom: '1px solid #F1F5F9', background: '#FAFAFA' }}>
                <AICreditProgressBar creditData={creditData} loading={loadingCredit} />
              </div>
            )}

            {/* Messages */}
            <div style={{ flex: 1, overflowY: 'auto', padding: '14px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {messages.length === 0 && (
                <div style={{ margin: 'auto 0', textAlign: 'center', padding: '16px 8px' }}>
                  <p style={{ fontSize: '13.5px', fontWeight: 600, color: '#334155', marginBottom: '12px' }}>
                    Ask anything about sales, menu, inventory, tables, or finance
                  </p>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', justifyContent: 'center' }}>
                    {QUICK_PROMPTS.map((p) => {
                      const Icon = p.icon;
                      return (
                        <button
                          key={p.label}
                          onClick={() => handleSend(p.query)}
                          disabled={isCreditsExhausted}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            padding: '6px 10px',
                            borderRadius: '9999px',
                            border: '1px solid #E2E8F0',
                            background: '#F8FAFC',
                            fontSize: '12px',
                            fontWeight: 600,
                            color: '#334155',
                            cursor: 'pointer',
                          }}
                        >
                          <Icon size={13} color={primaryColor} />
                          {p.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {messages.map((m) => {
                const isUser = m.role === 'user';

                // Collect completed tool outputs in this message to render KPI/table/chart cards
                const completedTools = (m.parts || [])
                  .filter((p) => isToolUIPart(p) && p.state === 'output-available')
                  .map((p: any) => ({
                    name: getToolNameFromPart(p),
                    args: p.input,
                    result: p.output,
                  }));
                const uiBlocks = completedTools.length > 0 ? buildUIBlocksFromToolCalls(completedTools) : [];

                return (
                  <div
                    key={m.id}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: isUser ? 'flex-end' : 'flex-start',
                      gap: '6px',
                    }}
                  >
                    {(m.parts || []).map((part: any, idx: number) => {
                      if (part.type === 'text' && part.text) {
                        return isUser ? (
                          <div
                            key={`${m.id}-${idx}`}
                            style={{
                              maxWidth: '82%',
                              padding: '8px 12px',
                              borderRadius: '14px 14px 2px 14px',
                              background: primaryColor,
                              color: '#FFFFFF',
                              fontSize: '13.5px',
                              lineHeight: 1.45,
                            }}
                          >
                            {part.text}
                          </div>
                        ) : (
                          <div
                            key={`${m.id}-${idx}`}
                            style={{
                              maxWidth: '94%',
                              padding: '8px 12px',
                              borderRadius: '14px 14px 14px 2px',
                              background: '#FFFFFF',
                              border: '1px solid #E2E8F0',
                              fontSize: '13.5px',
                            }}
                          >
                            <StructuredResponseRenderer content={part.text} primaryColor={primaryColor} />
                          </div>
                        );
                      }

                      if (isToolUIPart(part)) {
                        const toolName = getToolNameFromPart(part);

                        if (part.state === 'input-streaming' || part.state === 'input-available') {
                          return (
                            <div
                              key={`${part.toolCallId}-${idx}`}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '6px',
                                fontSize: '12px',
                                color: '#64748B',
                                padding: '4px 10px',
                                background: '#F8FAFC',
                                borderRadius: '9999px',
                                border: '1px solid #E2E8F0',
                              }}
                            >
                              <Loader2 size={12} style={{ animation: 'spin 1s linear infinite' }} />
                              Running {toolName}...
                            </div>
                          );
                        }

                        if (part.state === 'approval-requested' && !part.approval?.isAutomatic) {
                          return (
                            <div
                              key={`${part.toolCallId}-${idx}`}
                              style={{
                                width: '100%',
                                maxWidth: '94%',
                                padding: '12px',
                                borderRadius: '12px',
                                border: '1px solid #F59E0B',
                                background: '#FFFBEB',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '8px',
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 700, fontSize: '13px', color: '#92400E' }}>
                                <ShieldAlert size={15} />
                                Approval Required: {part.approval?.requestReason || toolName}
                              </div>
                              <pre
                                style={{
                                  margin: 0,
                                  padding: '8px',
                                  borderRadius: '8px',
                                  background: '#FFFFFF',
                                  border: '1px solid #FDE68A',
                                  fontSize: '11.5px',
                                  overflowX: 'auto',
                                  color: '#1E293B',
                                }}
                              >
                                {JSON.stringify(part.input, null, 2)}
                              </pre>
                              <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                                <button
                                  onClick={() =>
                                    addToolApprovalResponse({
                                      id: part.approval.id,
                                      approved: false,
                                      reason: 'Cancelled by user',
                                    })
                                  }
                                  style={{
                                    padding: '6px 12px',
                                    borderRadius: '8px',
                                    border: '1px solid #CBD5E1',
                                    background: '#FFFFFF',
                                    color: '#334155',
                                    fontSize: '12px',
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                  }}
                                >
                                  Deny
                                </button>
                                <button
                                  onClick={() =>
                                    addToolApprovalResponse({
                                      id: part.approval.id,
                                      approved: true,
                                    })
                                  }
                                  style={{
                                    padding: '6px 12px',
                                    borderRadius: '8px',
                                    border: 'none',
                                    background: primaryColor,
                                    color: '#FFFFFF',
                                    fontSize: '12px',
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                  }}
                                >
                                  Approve & Execute
                                </button>
                              </div>
                            </div>
                          );
                        }

                        if (part.state === 'approval-responded') {
                          return (
                            <div
                              key={`${part.toolCallId}-${idx}`}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '6px',
                                fontSize: '12px',
                                color: part.approval?.approved ? '#047857' : '#B91C1C',
                                padding: '4px 10px',
                                background: part.approval?.approved ? '#ECFDF5' : '#FEF2F2',
                                borderRadius: '8px',
                              }}
                            >
                              {part.approval?.approved ? <CheckCircle2 size={13} /> : <XCircle size={13} />}
                              {toolName}: {part.approval?.approved ? 'Approved' : 'Denied'}
                            </div>
                          );
                        }

                        if (part.state === 'output-denied') {
                          return (
                            <div
                              key={`${part.toolCallId}-${idx}`}
                              style={{ fontSize: '12px', color: '#B91C1C', padding: '4px 8px' }}
                            >
                              Action {toolName} was cancelled.
                            </div>
                          );
                        }

                        if (part.state === 'output-error') {
                          return (
                            <div
                              key={`${part.toolCallId}-${idx}`}
                              style={{ fontSize: '12px', color: '#B91C1C', padding: '4px 8px' }}
                            >
                              {toolName} error: {part.errorText || 'Failed'}
                            </div>
                          );
                        }
                      }

                      return null;
                    })}

                    {uiBlocks.length > 0 && (
                      <div style={{ width: '100%', maxWidth: '96%' }}>
                        <StructuredResponseRenderer content="" uiBlocks={uiBlocks} primaryColor={primaryColor} />
                      </div>
                    )}
                  </div>
                );
              })}

              {error && (
                <div
                  style={{
                    padding: '8px 12px',
                    borderRadius: '10px',
                    background: '#FEF2F2',
                    border: '1px solid #FECACA',
                    color: '#991B1B',
                    fontSize: '12.5px',
                  }}
                >
                  {(() => {
                    const msg = error.message || 'An error occurred while processing your request.';
                    try {
                      const parsed = JSON.parse(msg);
                      if (parsed?.error) return parsed.error;
                    } catch {}
                    return msg;
                  })()}
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            {isCreditsExhausted && (
              <div
                style={{
                  padding: '10px 14px',
                  background: '#FEF2F2',
                  borderTop: '1px solid #FEE2E2',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  color: '#991B1B',
                }}
              >
                <Lock size={14} color="#DC2626" />
                <span style={{ fontSize: '12px', fontWeight: 600 }}>
                  Credits used fully. If you want more, buy credits from admin. Credits reset every month.
                </span>
              </div>
            )}

            {/* Input */}
            <div style={{ padding: '10px 14px 14px', background: '#FFFFFF' }}>
              <div
                onClick={() => inputRef.current?.focus()}
                style={{
                  borderRadius: '20px',
                  border: '1px solid #E2E8F0',
                  background: isCreditsExhausted ? '#F1F5F9' : '#F8FAFC',
                  padding: '10px 14px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                }}
              >
                <input
                  ref={inputRef}
                  type="text"
                  value={inputMessage}
                  onChange={(e) => setInputMessage(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && handleSend()}
                  placeholder={isCreditsExhausted ? 'Credits used fully.' : 'Ask Qdine AI...'}
                  disabled={isLoading || isCreditsExhausted}
                  style={{
                    flex: 1,
                    border: 'none',
                    fontSize: '13.5px',
                    outline: 'none',
                    background: 'transparent',
                    color: '#0F172A',
                  }}
                />
                {isLoading ? (
                  <button
                    onClick={() => stop()}
                    style={{
                      padding: '4px 10px',
                      borderRadius: '9999px',
                      border: '1px solid #CBD5E1',
                      background: '#FFFFFF',
                      fontSize: '11.5px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    Stop
                  </button>
                ) : (
                  <button
                    onClick={() => handleSend()}
                    disabled={!inputMessage.trim() || isCreditsExhausted}
                    style={{
                      width: '32px',
                      height: '32px',
                      borderRadius: '50%',
                      background: !inputMessage.trim() || isCreditsExhausted ? '#CBD5E1' : primaryColor,
                      color: '#FFFFFF',
                      border: 'none',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: !inputMessage.trim() || isCreditsExhausted ? 'not-allowed' : 'pointer',
                    }}
                    aria-label="Send"
                  >
                    <ArrowUp size={16} />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
      <style jsx global>{`
        .ai-analyst-hover-btn {
          position: fixed;
          bottom: 28px;
          right: 28px;
          z-index: 9999;
          display: flex;
          align-items: center;
          justify-content: flex-start;
          width: 46px;
          height: 46px;
          padding: 0 13px;
          border-radius: 28px;
          background: ${primaryColor};
          color: #FFFFFF;
          border: none;
          cursor: pointer;
          box-shadow: 0 4px 18px ${primaryColor}4D;
          overflow: hidden;
          white-space: nowrap;
          transition: width 0.35s cubic-bezier(0.4, 0, 0.2, 1), box-shadow 0.2s ease, transform 0.25s ease, opacity 0.25s ease, visibility 0.25s ease;
          opacity: 1;
          visibility: visible;
        }
        .ai-analyst-hover-btn:hover {
          width: 145px;
          padding: 0 16px;
          box-shadow: 0 6px 22px ${primaryColor}66;
          transform: translateY(-2px);
        }
        .ai-analyst-label {
          opacity: 0;
          font-weight: 700;
          font-size: 14px;
          letter-spacing: 0.01em;
          margin-left: 8px;
          transition: opacity 0.2s ease 0.08s;
          pointer-events: none;
        }
        .ai-analyst-hover-btn:hover .ai-analyst-label {
          opacity: 1;
        }
        .ai-panel-backdrop {
          position: fixed;
          inset: 0;
          z-index: 9998;
          background: rgba(15, 23, 42, 0.14);
          backdrop-filter: blur(2px);
          -webkit-backdrop-filter: blur(2px);
          opacity: 0;
          pointer-events: none;
          transition: opacity 0.34s cubic-bezier(0.16, 1, 0.3, 1);
        }
        .ai-panel-backdrop.visible {
          opacity: 1;
          pointer-events: auto;
        }
        .ai-panel-wrap {
          position: fixed;
          bottom: 20px;
          right: 20px;
          width: min(420px, calc(100vw - 32px));
          height: min(560px, calc(100vh - 40px));
          max-width: calc(100vw - 32px);
          max-height: calc(100vh - 40px);
          z-index: 9999;
          font-family: inherit;
          transform-origin: bottom right;
          will-change: width, height;
          transition:
            width 0.3s cubic-bezier(0.22, 1, 0.36, 1),
            height 0.3s cubic-bezier(0.22, 1, 0.36, 1);
        }
        .ai-panel-wrap.expanded {
          bottom: 20px;
          right: 20px;
          width: calc(100vw - 240px);
          height: calc(100vh - 40px);
          max-width: none;
          max-height: none;
        }
        body:has(.sidebar.collapsed) .ai-panel-wrap.expanded {
          width: calc(100vw - 108px);
        }
        body:has(.sidebar.maximized-hidden) .ai-panel-wrap.expanded {
          width: calc(100vw - 40px);
        }
        @media (max-width: 768px) {
          .ai-expand-btn {
            display: none !important;
          }
          .ai-panel-wrap,
          .ai-panel-wrap.expanded {
            bottom: 10px;
            right: 10px;
            width: calc(100vw - 20px) !important;
            height: calc(100dvh - 20px) !important;
            max-width: none !important;
            max-height: none !important;
          }
        }
        @keyframes spin {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }
      `}</style>
    </>
  );
}

