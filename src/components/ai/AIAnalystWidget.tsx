'use client';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useParams } from 'next/navigation';
import { useChat } from '@ai-sdk/react';
import {
  DefaultChatTransport,
  isToolUIPart,
  lastAssistantMessageIsCompleteWithApprovalResponses,
} from 'ai';
import {
  Bot,
  Send,
  Sparkles,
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
  User,
  Lock,
  ArrowUp,
} from 'lucide-react';
import { useRestaurant } from '@/hooks/useRestaurant';
import { AICreditProgressBar, AICreditData } from './AICreditProgressBar';
import { GenerativeToolRenderer } from './GenerativeToolRenderer';

const QDINE_LOGO_URL = 'https://ik.imagekit.io/j2q8x5lu0/qdine/qdine-logo-rotated.png';

const QUICK_PROMPTS = [
  { label: 'Sales Summary', query: 'How much did we sell yesterday vs today?', icon: TrendingUp },
  { label: 'Top Products', query: 'What are our top 5 best selling items this week?', icon: ShoppingBag },
  { label: 'Peak Rush Hours', query: 'What time of day do we make the most sales?', icon: Clock },
  { label: 'Cancellations', query: 'Analyze our order cancellation rate and revenue lost.', icon: AlertTriangle },
  { label: 'Weekly Compare', query: 'Compare our sales performance between this week and last week.', icon: Activity },
  { label: 'Low Stock Alert', query: 'Which items are currently low in stock or out of stock?', icon: Zap },
];

export function AIAnalystWidget({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const { slug } = useParams();
  const slugStr = Array.isArray(slug) ? slug[0] : slug;
  const { restaurant } = useRestaurant();
  const primaryColor = restaurant?.primary_color || '#059669';

  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [isExpanded, setIsExpanded] = useState(false);
  const [inputMessage, setInputMessage] = useState('');
  const [creditData, setCreditData] = useState<AICreditData | null>(null);
  const [loadingCredit, setLoadingCredit] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: '/api/ai/chat',
        headers: (): Record<string, string> => (slugStr ? { 'x-restaurant-slug': slugStr } : {}),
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
    clearError,
  } = useChat({
    transport,
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses,
    onFinish: () => {
      fetchCreditData();
    },
  });

  const isLoading = status === 'submitted' || status === 'streaming';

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

  useEffect(() => {
    if (slugStr && isOpen) {
      fetchCreditData();
    }
  }, [slugStr, isOpen]);

  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen, status]);

  useEffect(() => {
    if (isOpen && !isLoading) {
      const timer = setTimeout(() => inputRef.current?.focus(), 50);
      return () => clearTimeout(timer);
    }
  }, [isOpen, isLoading]);

  const handleSend = (text?: string) => {
    const content = (text ?? inputMessage).trim();
    if (!content || isLoading) return;
    clearError();
    if (!text) setInputMessage('');
    sendMessage({ text: content });
  };

  const creditsExhausted = Boolean(
    creditData &&
      (creditData.remaining_credits <= 0 ||
        creditData.used_credits >= creditData.allocated_credits)
  );

  return (
    <>
      {/* Floating Launcher Button */}
      {!isOpen && (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          className="ai-analyst-hover-btn"
          style={{
            position: 'fixed',
            bottom: '20px',
            right: '20px',
            zIndex: 9998,
            height: '52px',
            width: '52px',
            borderRadius: '999px',
            border: 'none',
            background: `linear-gradient(135deg, ${primaryColor}, #0F172A)`,
            color: '#FFFFFF',
            boxShadow: `0 6px 20px ${primaryColor}55`,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
            transition: 'all 0.28s cubic-bezier(0.22, 1, 0.36, 1)',
          }}
          aria-label="Open AI Business Analyst"
        >
          <Sparkles size={20} style={{ flexShrink: 0 }} />
          <span className="ai-analyst-label" style={{ whiteSpace: 'nowrap' }}>
            Qdine AI
          </span>
        </button>
      )}

      {/* Backdrop */}
      <div
        className={`ai-panel-backdrop ${isOpen ? 'visible' : ''}`}
        onClick={() => setIsOpen(false)}
      />

      {/* Chat Panel */}
      {isOpen && (
        <div
          className={`ai-panel-wrap ${isExpanded ? 'expanded' : ''}`}
          style={{
            display: 'flex',
            flexDirection: 'column',
            borderRadius: '20px',
            background: '#FFFFFF',
            border: '1px solid #E2E8F0',
            boxShadow: '0 24px 60px rgba(15, 23, 42, 0.18)',
            overflow: 'hidden',
          }}
        >
          {/* Header */}
          <div
            style={{
              padding: '14px 16px',
              background: `linear-gradient(135deg, #0F172A, ${primaryColor})`,
              color: '#FFFFFF',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
              <img
                src={QDINE_LOGO_URL}
                alt="Qdine AI"
                style={{ width: '28px', height: '28px', borderRadius: '8px', objectFit: 'cover' }}
              />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '14px', fontWeight: 800, letterSpacing: '-0.01em' }}>
                  Qdine AI Analyst
                </div>
                <div style={{ fontSize: '11px', opacity: 0.85 }}>
                  Vercel AI SDK • Generative UI
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={() => setMessages([])}
                  title="Clear chat"
                  style={{
                    background: 'rgba(255,255,255,0.14)',
                    border: 'none',
                    color: '#FFFFFF',
                    borderRadius: '8px',
                    padding: '6px',
                    cursor: 'pointer',
                    display: 'flex',
                  }}
                >
                  <Trash2 size={15} />
                </button>
              )}
              <button
                type="button"
                className="ai-expand-btn"
                onClick={() => setIsExpanded((v) => !v)}
                title={isExpanded ? 'Collapse' : 'Expand'}
                style={{
                  background: 'rgba(255,255,255,0.14)',
                  border: 'none',
                  color: '#FFFFFF',
                  borderRadius: '8px',
                  padding: '6px',
                  cursor: 'pointer',
                  display: 'flex',
                }}
              >
                {isExpanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                title="Close"
                style={{
                  background: 'rgba(255,255,255,0.14)',
                  border: 'none',
                  color: '#FFFFFF',
                  borderRadius: '8px',
                  padding: '6px',
                  cursor: 'pointer',
                  display: 'flex',
                }}
              >
                <X size={15} />
              </button>
            </div>
          </div>

          {/* Credits Bar */}
          {creditData && (
            <div style={{ padding: '8px 14px', borderBottom: '1px solid #F1F5F9', background: '#F8FAFC' }}>
              <AICreditProgressBar
                creditData={creditData}
                loading={loadingCredit}
              />
            </div>
          )}

          {/* Messages Area */}
          <div
            style={{
              flex: 1,
              overflowY: 'auto',
              padding: '16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
              background: '#F8FAFC',
            }}
          >
            {messages.length === 0 ? (
              <div style={{ marginTop: '8px' }}>
                <div
                  style={{
                    padding: '14px',
                    borderRadius: '14px',
                    background: '#FFFFFF',
                    border: '1px solid #E2E8F0',
                    marginBottom: '14px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                    <Bot size={18} color={primaryColor} />
                    <span style={{ fontSize: '13.5px', fontWeight: 800, color: '#0F172A' }}>
                      Ask anything about your restaurant
                    </span>
                  </div>
                  <p style={{ margin: 0, fontSize: '12.5px', color: '#475569', lineHeight: 1.5 }}>
                    I can analyze sales trends, kitchen timing, inventory, P&amp;L, and table performance with live interactive charts—or help update menu items and expenses with your approval.
                  </p>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px' }}>
                  {QUICK_PROMPTS.map((qp) => {
                    const Icon = qp.icon;
                    return (
                      <button
                        key={qp.label}
                        type="button"
                        onClick={() => handleSend(qp.query)}
                        disabled={creditsExhausted || isLoading}
                        style={{
                          textAlign: 'left',
                          padding: '10px',
                          borderRadius: '12px',
                          border: '1px solid #E2E8F0',
                          background: '#FFFFFF',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          fontSize: '12px',
                          fontWeight: 700,
                          color: '#0F172A',
                        }}
                      >
                        <Icon size={14} color={primaryColor} style={{ flexShrink: 0 }} />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {qp.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              messages.map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <div
                    key={msg.id}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: isUser ? 'flex-end' : 'flex-start',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        marginBottom: '4px',
                        fontSize: '11px',
                        fontWeight: 700,
                        color: '#64748B',
                      }}
                    >
                      {isUser ? (
                        <>
                          <span>You</span>
                          <User size={12} />
                        </>
                      ) : (
                        <>
                          <Bot size={12} color={primaryColor} />
                          <span>Qdine AI</span>
                        </>
                      )}
                    </div>

                    <div
                      style={{
                        maxWidth: isUser ? '85%' : '100%',
                        width: isUser ? 'auto' : '100%',
                        padding: isUser ? '10px 14px' : '12px 14px',
                        borderRadius: isUser ? '16px 16px 4px 16px' : '16px 16px 16px 4px',
                        background: isUser ? primaryColor : '#FFFFFF',
                        color: isUser ? '#FFFFFF' : '#0F172A',
                        border: isUser ? 'none' : '1px solid #E2E8F0',
                        fontSize: '13px',
                        lineHeight: 1.55,
                        boxShadow: '0 2px 8px rgba(15, 23, 42, 0.04)',
                      }}
                    >
                      {msg.parts.map((part, idx) => {
                        if (part.type === 'text') {
                          return (
                            <div key={idx} style={{ whiteSpace: 'pre-wrap' }}>
                              {part.text}
                            </div>
                          );
                        }
                        if (isToolUIPart(part)) {
                          return (
                            <GenerativeToolRenderer
                              key={(part as any).toolCallId || idx}
                              part={part}
                              primaryColor={primaryColor}
                              onApprove={(id) =>
                                addToolApprovalResponse({ id, approved: true })
                              }
                              onDeny={(id) =>
                                addToolApprovalResponse({ id, approved: false })
                              }
                            />
                          );
                        }
                        return null;
                      })}
                    </div>
                  </div>
                );
              })
            )}

            {error && (
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: '10px',
                  background: '#FEF2F2',
                  border: '1px solid #FECACA',
                  color: '#991B1B',
                  fontSize: '12.5px',
                }}
              >
                {error.message || 'Something went wrong. Please try again.'}
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Input Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
            style={{
              padding: '12px 14px',
              background: '#FFFFFF',
              borderTop: '1px solid #E2E8F0',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            {creditsExhausted ? (
              <div
                style={{
                  flex: 1,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '10px 12px',
                  borderRadius: '12px',
                  background: '#FEF2F2',
                  color: '#991B1B',
                  fontSize: '12px',
                  fontWeight: 600,
                }}
              >
                <Lock size={14} />
                <span>Monthly AI credits exhausted. Upgrade or contact admin.</span>
              </div>
            ) : (
              <>
                <input
                  ref={inputRef}
                  type="text"
                  value={inputMessage}
                  onChange={(e) => setInputMessage(e.target.value)}
                  placeholder="Ask about sales, top items, inventory, tables..."
                  disabled={isLoading}
                  style={{
                    flex: 1,
                    padding: '10px 14px',
                    borderRadius: '12px',
                    border: '1px solid #CBD5E1',
                    fontSize: '13px',
                    outline: 'none',
                    background: '#F8FAFC',
                    color: '#0F172A',
                  }}
                />
                <button
                  type="submit"
                  disabled={!inputMessage.trim() || isLoading}
                  style={{
                    width: '38px',
                    height: '38px',
                    borderRadius: '12px',
                    border: 'none',
                    background: !inputMessage.trim() || isLoading ? '#CBD5E1' : primaryColor,
                    color: '#FFFFFF',
                    cursor: !inputMessage.trim() || isLoading ? 'not-allowed' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                  aria-label="Send message"
                >
                  {isLoading ? <Send size={15} style={{ opacity: 0.6 }} /> : <ArrowUp size={16} />}
                </button>
              </>
            )}
          </form>
        </div>
      )}

      <style jsx global>{`
        .ai-analyst-hover-btn:hover {
          width: 145px !important;
          padding: 0 16px;
          box-shadow: 0 6px 22px ${primaryColor}66 !important;
          transform: translateY(-2px);
        }
        .ai-analyst-label {
          opacity: 0;
          font-weight: 700;
          font-size: 14px;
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
          opacity: 0;
          pointer-events: none;
          transition: opacity 0.25s ease;
        }
        .ai-panel-backdrop.visible {
          opacity: 1;
          pointer-events: auto;
        }
        .ai-panel-wrap {
          position: fixed;
          bottom: 20px;
          right: 20px;
          width: min(440px, calc(100vw - 32px));
          height: min(580px, calc(100vh - 40px));
          z-index: 9999;
          transition: width 0.28s ease, height 0.28s ease;
        }
        .ai-panel-wrap.expanded {
          width: calc(100vw - 240px);
          height: calc(100vh - 40px);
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
