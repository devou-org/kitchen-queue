'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useParams } from 'next/navigation';
import {
  Bot, Send, Sparkles, Trash2, TrendingUp, ShoppingBag,
  Clock, AlertTriangle, Activity, Zap, RefreshCw, X, Maximize2, Minimize2,
  ChevronRight, MessageSquare, User, Lock, ArrowUp, Mic, MicOff, Loader2
} from 'lucide-react';

import { useRestaurant } from '@/hooks/useRestaurant';
import { useVoiceToText } from '@/hooks/useVoiceToText';
import { AICreditProgressBar, AICreditData } from './AICreditProgressBar';
import { AgentTimeline, AgentStepItem } from './AgentTimeline';
import { StructuredResponseRenderer } from './StructuredResponseRenderer';
import { ConfirmationCardList, PendingConfirmationData } from './ActionConfirmationCard';
import { buildUIBlocksFromToolCalls, AIUIBlock } from '@/modules/ai/ui/ai-ui-builder';

interface ChatMessage {
  id?: string;
  role: 'user' | 'model';
  content: string;
  tool_calls?: any[];
  tool_results?: any[];
  uiBlocks?: AIUIBlock[];
  confirmations?: PendingConfirmationData[];
  steps?: AgentStepItem[];
  tokens_used?: number;
  created_at?: string;
}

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

export function AIAnalystWidget({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const { slug } = useParams();
  const slugStr = Array.isArray(slug) ? slug[0] : slug;
  const { restaurant } = useRestaurant();
  const primaryColor = restaurant?.primary_color || '#059669';

  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [isExpanded, setIsExpanded] = useState(false);
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputMessage, setInputMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [activeToolStep, setActiveToolStep] = useState<string | null>(null);
  const [liveSteps, setLiveSteps] = useState<AgentStepItem[]>([]);
  const [streamingText, setStreamingText] = useState<string>('');
  const [creditData, setCreditData] = useState<AICreditData | null>(null);
  const [loadingCredit, setLoadingCredit] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const activeSessionIdRef = useRef<string | null>(activeSessionId);
  useEffect(() => {
    activeSessionIdRef.current = activeSessionId;
  }, [activeSessionId]);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    if (isOpen) {
      scrollToBottom();
    }
  }, [messages, activeToolStep, isOpen]);

  useEffect(() => {
    if (slugStr && isOpen) {
      if (sessions.length === 0) {
        fetchSessions();
      }
      fetchCreditData();
    }
  }, [slugStr, isOpen]);

  useEffect(() => {
    if (isOpen && !loading) {
      const timer = setTimeout(() => {
        inputRef.current?.focus();
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [isOpen, loading, activeSessionId]);

  const fetchCreditData = async () => {
    if (!slugStr) return;
    setLoadingCredit(true);
    try {
      const res = await fetch(`/api/ai/credits?slug=${slugStr}`, {
        headers: { 'x-restaurant-slug': slugStr }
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
      const res = await fetch('/api/ai/chat', { headers });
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
      const res = await fetch(`/api/ai/chat?sessionId=${sessionId}`, { headers });
      const data = await res.json();
      if (data.success && data.messages) {
        const hydrated: ChatMessage[] = data.messages.map((m: any) => {
          const rawCalls = Array.isArray(m.tool_calls) ? m.tool_calls : [];
          const rawResults = Array.isArray(m.tool_results) ? m.tool_results : [];
          const mergedCalls = rawCalls.map((tc: any, idx: number) => ({
            name: tc?.name,
            args: tc?.args,
            result: tc?.result ?? rawResults[idx],
          }));
          const uiBlocks = mergedCalls.length > 0 ? buildUIBlocksFromToolCalls(mergedCalls) : undefined;
          const confirmations: PendingConfirmationData[] = mergedCalls
            .map((c: any) => c?.result)
            .filter((r: any) => r && r.confirmation_required && r.action_id && r.preview);
          return {
            ...m,
            tool_calls: mergedCalls,
            uiBlocks,
            confirmations: confirmations.length > 0 ? confirmations : undefined,
          };
        });
        setMessages(hydrated);
      }
    } catch (err) {
      console.error('Failed to fetch AI messages:', err);
    }
  };

  const handleSelectSession = (sessionId: string) => {
    setActiveSessionId(sessionId);
    fetchMessages(sessionId);
  };

  const handleNewChat = () => {
    setActiveSessionId(null);
    setMessages([]);
  };

  const handleClearHistory = async () => {
    try {
      const headers: Record<string, string> = slugStr ? { 'x-restaurant-slug': slugStr } : {};
      await fetch('/api/ai/chat', {
        method: 'DELETE',
        headers
      });
      setActiveSessionId(null);
      setMessages([]);
      setSessions([]);
    } catch (err) {
      console.error('Failed to clear history:', err);
    }
  };

  const isCreditsExhausted = Boolean(
    creditData && (creditData.remaining_credits <= 0 || creditData.used_credits >= creditData.allocated_credits)
  );

  const voicePrefixRef = useRef('');
  const {
    isListening,
    isTranscribing,
    isSupported: isVoiceSupported,
    voiceError,
    clearVoiceError,
    toggleListening,
  } = useVoiceToText({
    slug: slugStr,
    onTranscript: (text, isFinal) => {
      const prefix = voicePrefixRef.current;
      const combined = prefix ? `${prefix} ${text}` : text;
      setInputMessage(combined);
      if (isFinal) {
        inputRef.current?.focus();
      }
    },
  });

  const handleToggleVoice = () => {
    if (!isListening) {
      voicePrefixRef.current = inputMessage.trim();
    }
    toggleListening();
  };

  const handleSendMessage = async (textToSend?: string) => {
    if (isCreditsExhausted) {
      setMessages(prev => [
        ...prev,
        {
          role: 'model',
          content: '⚠️ Credits used fully. If you want more, buy credits from admin. Credits reset every month.',
          created_at: new Date().toISOString()
        }
      ]);
      return;
    }

    const text = (textToSend || inputMessage).trim();
    if (!text || loading) return;

    setInputMessage('');
    const userMsg: ChatMessage = { role: 'user', content: text, created_at: new Date().toISOString() };
    setMessages(prev => [...prev, userMsg]);
    setLoading(true);
    const initialSteps: AgentStepItem[] = [
      { id: 'understand', label: 'Understanding your request', status: 'running' },
    ];
    setLiveSteps(initialSteps);
    setStreamingText('');
    setActiveToolStep('Understanding your request...');

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 90000);

    let accumulatedText = '';
    let collectedSteps: AgentStepItem[] = [...initialSteps];
    let collectedBlocks: AIUIBlock[] = [];
    let collectedConfirmations: PendingConfirmationData[] = [];
    let donePayload: any = null;
    let streamError: string | null = null;

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json'
      };
      if (slugStr) headers['x-restaurant-slug'] = slugStr;

      const res = await fetch('/api/ai/chat/stream', {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          message: text,
          sessionId: activeSessionId || undefined
        })
      });

      if (!res.ok || !res.body) {
        const errData = await res.json().catch(() => ({}));
        if (errData.creditsExhausted || res.status === 403) {
          fetchCreditData();
        }
        setMessages(prev => [
          ...prev,
          {
            role: 'model',
            content: `⚠️ ${errData.error || 'Unable to process request right now. Please try again.'}`,
            created_at: new Date().toISOString()
          }
        ]);
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() || '';

        for (const rawEvent of events) {
          const line = rawEvent.split('\n').find(l => l.startsWith('data: '));
          if (!line) continue;

          try {
            const ev = JSON.parse(line.slice(6));
            if (ev.type === 'ack') {
              setActiveToolStep(ev.message);
              if (ev.sessionId && ev.sessionId !== activeSessionIdRef.current) {
                activeSessionIdRef.current = ev.sessionId;
                setActiveSessionId(ev.sessionId);
                fetchSessions(true);
              }
            } else if (ev.type === 'step') {
              setActiveToolStep(ev.label);
              const idx = collectedSteps.findIndex(s => s.id === ev.id);
              const nextItem: AgentStepItem = { id: ev.id, label: ev.label, status: ev.status, detail: ev.detail };
              if (idx >= 0) collectedSteps = collectedSteps.map((s, i) => (i === idx ? nextItem : s));
              else collectedSteps = [...collectedSteps, nextItem];
              setLiveSteps(collectedSteps);
            } else if (ev.type === 'token') {
              accumulatedText += ev.text;
              setStreamingText(accumulatedText);
            } else if (ev.type === 'ui_blocks') {
              collectedBlocks = ev.blocks || [];
            } else if (ev.type === 'confirmation') {
              collectedConfirmations = [...collectedConfirmations, ev.data];
            } else if (ev.type === 'error') {
              streamError = ev.message;
            } else if (ev.type === 'done') {
              donePayload = ev.payload;
              if (donePayload?.sessionId && donePayload.sessionId !== activeSessionIdRef.current) {
                activeSessionIdRef.current = donePayload.sessionId;
                setActiveSessionId(donePayload.sessionId);
                fetchSessions(true);
              }
            }
          } catch {
            // ignore malformed SSE chunk
          }
        }
      }

      const finalContent = donePayload?.message || accumulatedText || streamError || 'Completed.';
      const assistantMsg: ChatMessage = {
        role: 'model',
        content: streamError && !donePayload?.success ? `⚠️ ${finalContent}` : finalContent,
        tool_calls: donePayload?.toolCalls,
        uiBlocks: donePayload?.uiBlocks || collectedBlocks,
        confirmations: donePayload?.confirmations || collectedConfirmations,
        steps: collectedSteps,
        tokens_used: donePayload?.tokens?.total,
        created_at: new Date().toISOString(),
      };
      setMessages(prev => [...prev, assistantMsg]);
    } catch (err: any) {
      const isAbort = err?.name === 'AbortError';
      setMessages(prev => [
        ...prev,
        {
          role: 'model',
          content: isAbort
            ? '⚠️ Request timed out. Please try again.'
            : '⚠️ Connection interrupted. Please try again.',
          steps: collectedSteps,
          created_at: new Date().toISOString()
        }
      ]);
    } finally {
      clearTimeout(timeoutId);
      setLoading(false);
      setActiveToolStep(null);
      setLiveSteps([]);
      setStreamingText('');
      fetchCreditData();
    }
  };

  const formatContent = (content: string) => {
    const lines = content.split('\n');
    return lines.map((line, idx) => {
      if (line.startsWith('### ')) {
        return <h3 key={idx} style={{ fontSize: '14px', fontWeight: 800, marginTop: '12px', marginBottom: '6px', color: '#0F172A' }}>{line.replace('### ', '')}</h3>;
      }
      if (line.startsWith('## ') || line.startsWith('# ')) {
        return <h2 key={idx} style={{ fontSize: '15px', fontWeight: 800, marginTop: '14px', marginBottom: '8px', color: '#0F172A' }}>{line.replace(/^#+\s*/, '')}</h2>;
      }
      if (line.startsWith('- ') || line.startsWith('* ')) {
        const bulletText = line.substring(2);
        return (
          <div key={idx} style={{ display: 'flex', gap: '6px', marginBottom: '4px', alignItems: 'flex-start' }}>
            <span style={{ color: '#059669', fontWeight: 'bold' }}>•</span>
            <span dangerouslySetInnerHTML={{ __html: formatBold(bulletText) }} />
          </div>
        );
      }
      if (line.trim() === '') {
        return <div key={idx} style={{ height: '6px' }} />;
      }
      return (
        <p key={idx} style={{ marginBottom: '6px', lineHeight: 1.5 }} dangerouslySetInnerHTML={{ __html: formatBold(line) }} />
      );
    });
  };

  const formatBold = (text: string) => {
    return text.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
  };

  const [isNearBottom, setIsNearBottom] = useState(false);

  useEffect(() => {
    const handleOpen = () => setIsOpen(true);
    window.addEventListener('open-ai-analyst', handleOpen);
    return () => window.removeEventListener('open-ai-analyst', handleOpen);
  }, []);

  useEffect(() => {
    const handleScroll = () => {
      const scrollY = window.scrollY || document.documentElement.scrollTop || 0;
      const windowHeight = window.innerHeight;
      const docHeight = Math.max(
        document.body.scrollHeight,
        document.documentElement.scrollHeight,
        document.body.offsetHeight,
        document.documentElement.offsetHeight
      );

      // When the user scrolls near the bottom of the page (within 90px of bottom),
      // make the floating button fade out so it doesn't intercept pagination/footer controls.
      if (docHeight > windowHeight + 50) {
        const distanceFromBottom = docHeight - (scrollY + windowHeight);
        setIsNearBottom(distanceFromBottom <= 90);
      } else {
        setIsNearBottom(false);
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', handleScroll, { passive: true });
    handleScroll();

    return () => {
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', handleScroll);
    };
  }, []);

  return (
    <>
      {/* Compact Icon Floating Button (Expands on Hover) */}
      {!isOpen && (
        <button
          className={`ai-analyst-hover-btn ${isNearBottom ? 'ai-hidden-bottom' : ''}`}
          onClick={() => setIsOpen(true)}
          title="AI Analyst"
        >
          <Bot size={20} style={{ flexShrink: 0 }} />
          <span className="ai-analyst-label">AI Analyst</span>
        </button>
      )}

      {/* Subtle Backdrop when enlarged */}
      {isOpen && (
        <div
          className={`ai-panel-backdrop ${isExpanded ? 'visible' : ''}`}
          onClick={() => isExpanded && setIsExpanded(false)}
          aria-hidden="true"
        />
      )}

      {/* Expanded Floating Chat Panel */}
      {isOpen && (
        <div className={`ai-panel-wrap ${isExpanded ? 'expanded' : ''}`}>
        <div
          style={{
            width: '100%',
            height: '100%',
            background: '#FFFFFF',
            borderRadius: isExpanded ? '20px' : '24px',
            border: '1px solid #E2E8F0',
            boxShadow: isExpanded
              ? `0 28px 70px rgba(15, 23, 42, 0.22), 0 12px 28px ${primaryColor}1F`
              : `0 20px 50px rgba(15, 23, 42, 0.15), 0 10px 20px ${primaryColor}1A`,
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            transition:
              'border-radius 0.42s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.42s cubic-bezier(0.16, 1, 0.3, 1)',
            animation: 'slideUp 0.28s cubic-bezier(0.16, 1, 0.3, 1)'
          }}
        >
          {/* Minimal Header */}
          <div style={{
            padding: '12px 16px',
            background: '#FFFFFF',
            borderBottom: '1px solid #F1F5F9',
            color: '#0F172A',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            position: 'relative',
            zIndex: 10
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div style={{ width: '26px', height: '26px', borderRadius: '50%', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid #E2E8F0' }}>
                <img
                  src={QDINE_LOGO_URL}
                  alt="Qdine Logo"
                  style={{ width: '100%', height: '100%', objectFit: 'cover', transform: 'scale(1.3)' }}
                />
              </div>
              <h3 style={{ fontSize: '14px', fontWeight: 700, margin: 0, color: '#0F172A' }}>
                Qdine AI Analyst
              </h3>
              <AICreditProgressBar creditData={creditData} loading={loadingCredit} />
            </div>

            {/* Minimal Controls */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
              <button
                onClick={handleNewChat}
                title="New Chat"
                style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', color: '#64748B', padding: '6px', borderRadius: '8px', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
              >
                <Sparkles size={14} />
              </button>

              {messages.length > 0 && (
                <button
                  onClick={handleClearHistory}
                  title="Clear Chat"
                  style={{ background: '#FEF2F2', border: '1px solid #FEE2E2', color: '#EF4444', padding: '6px', borderRadius: '8px', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
                >
                  <Trash2 size={14} />
                </button>
              )}

              <button
                onClick={() => setIsExpanded(!isExpanded)}
                title={isExpanded ? 'Minimize width' : 'Maximize width'}
                style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', color: '#64748B', padding: '6px', borderRadius: '8px', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
              >
                {isExpanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
              </button>

              <button
                onClick={() => setIsOpen(false)}
                title="Close"
                style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', color: '#64748B', padding: '6px', borderRadius: '8px', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
              >
                <X size={14} />
              </button>
            </div>
          </div>

          {/* Messages Body */}
          <div style={{ flex: 1, padding: '16px', overflowY: 'auto', overflowX: 'hidden', display: 'flex', flexDirection: 'column', gap: '14px', background: '#F8FAFC' }}>
            {messages.length === 0 && !loading && (
              <div
                style={{
                  textAlign: 'center',
                  margin: 'auto',
                  padding: isExpanded ? '32px 24px' : '16px 8px',
                  width: '100%',
                  maxWidth: '760px',
                }}
              >
                <div style={{
                  width: '44px', height: '44px', borderRadius: '50%',
                  background: '#FFFFFF', border: '1px solid #E2E8F0',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  margin: '0 auto 14px', overflow: 'hidden', flexShrink: 0
                }}>
                  <img src={QDINE_LOGO_URL} alt="Qdine Logo" style={{ width: '100%', height: '100%', objectFit: 'cover', transform: 'scale(1.3)' }} />
                </div>
                <h4 style={{ fontSize: isExpanded ? '26px' : '18px', fontWeight: 700, color: '#0F172A', marginBottom: '8px', letterSpacing: '-0.02em' }}>
                  How can I help you today?
                </h4>
                <p style={{ fontSize: '13px', color: '#64748B', maxWidth: '460px', margin: '0 auto 24px', lineHeight: 1.5 }}>
                  Ask about sales, peak hours, menu products, orders, tables, or inventory.
                </p>

                {/* Quick Prompts */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: isExpanded ? 'repeat(3, minmax(0, 1fr))' : '1fr',
                    gap: '12px',
                    textAlign: 'left',
                  }}
                >
                  {QUICK_PROMPTS.slice(0, 3).map((item, idx) => {
                    return (
                      <button
                        key={idx}
                        onClick={() => !isCreditsExhausted && handleSendMessage(item.query)}
                        disabled={isCreditsExhausted || loading}
                        style={{
                          padding: isExpanded ? '16px' : '12px 14px',
                          minHeight: isExpanded ? '92px' : 'auto',
                          borderRadius: '16px',
                          border: '1px solid #E2E8F0',
                          background: isCreditsExhausted ? '#F8FAFC' : '#FFFFFF',
                          cursor: isCreditsExhausted || loading ? 'not-allowed' : 'pointer',
                          opacity: isCreditsExhausted ? 0.6 : 1,
                          display: 'flex',
                          alignItems: 'flex-start',
                          justifyContent: 'flex-start',
                          textAlign: 'left',
                          transition: 'border-color 0.15s ease, box-shadow 0.15s ease',
                        }}
                        onMouseEnter={(e) => {
                          if (!isCreditsExhausted) {
                            e.currentTarget.style.borderColor = primaryColor;
                            e.currentTarget.style.boxShadow = '0 4px 12px rgba(15, 23, 42, 0.05)';
                          }
                        }}
                        onMouseLeave={(e) => {
                          if (!isCreditsExhausted) {
                            e.currentTarget.style.borderColor = '#E2E8F0';
                            e.currentTarget.style.boxShadow = 'none';
                          }
                        }}
                      >
                        <span style={{ fontSize: '12.5px', fontWeight: 500, lineHeight: 1.45, color: isCreditsExhausted ? '#94A3B8' : '#334155' }}>
                          {item.query}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Chat List */}
            {messages.map((msg, idx) => {
              const isUser = msg.role === 'user';
              return (
                <div
                  key={idx}
                  style={{
                    display: 'flex',
                    gap: '8px',
                    flexDirection: isUser ? 'row-reverse' : 'row',
                    alignItems: 'flex-start'
                  }}
                >
                  <div style={{
                    width: '24px',
                    height: '24px',
                    borderRadius: '50%',
                    background: isUser ? '#F1F5F9' : '#FFFFFF',
                    color: isUser ? primaryColor : '#FFFFFF',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                    border: '1px solid #E2E8F0',
                    overflow: 'hidden'
                  }}>
                    {isUser ? (
                      restaurant?.logo_url ? (
                        <img src={restaurant.logo_url} alt={restaurant.name || 'Restaurant'} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      ) : (
                        <div style={{ fontSize: '11px', fontWeight: 800, color: primaryColor }}>
                          {restaurant?.name ? restaurant.name.charAt(0).toUpperCase() : <User size={13} />}
                        </div>
                      )
                    ) : (
                      <img src={QDINE_LOGO_URL} alt="Qdine" style={{ width: '100%', height: '100%', objectFit: 'cover', transform: 'scale(1.3)' }} />
                    )}
                  </div>

                  <div className="selectable-text" style={{ maxWidth: '82%', minWidth: 0, userSelect: 'text', WebkitUserSelect: 'text' }}>
                    <div style={{
                      padding: '8px 12px',
                      borderRadius: isUser ? '14px 14px 2px 14px' : '14px 14px 14px 2px',
                      background: isUser ? primaryColor : '#FFFFFF',
                      color: isUser ? '#FFFFFF' : '#0F172A',
                      border: isUser ? 'none' : '1px solid #E2E8F0',
                      fontSize: '13px',
                      lineHeight: 1.45,
                      boxShadow: isUser ? 'none' : '0 1px 3px rgba(0, 0, 0, 0.02)'
                    }}>
                      {isUser ? (
                        <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{msg.content}</p>
                      ) : (
                        <div>
                          {msg.steps && msg.steps.length > 0 && (
                            <AgentTimeline steps={msg.steps} primaryColor={primaryColor} />
                          )}
                          <StructuredResponseRenderer
                            content={msg.content}
                            uiBlocks={msg.uiBlocks}
                            toolCalls={msg.tool_calls}
                            primaryColor={primaryColor}
                          />
                          {msg.confirmations && msg.confirmations.length > 0 && (
                            <ConfirmationCardList
                              confirmations={msg.confirmations}
                              slug={slugStr}
                              primaryColor={primaryColor}
                            />
                          )}
                        </div>
                      )}
                    </div>

                    {/* Function/tool call badges (e.g. Verified via getSalesSummary()) are hidden from frontend UI */}
                  </div>
                </div>
              );
            })}

            {/* Minimal Claude-like Streaming Timeline & Progressive Text */}
            {loading && (
              <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
                <div style={{
                  width: '24px', height: '24px', borderRadius: '50%',
                  background: '#FFFFFF', border: '1px solid #E2E8F0',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, overflow: 'hidden'
                }}>
                  <img src={QDINE_LOGO_URL} alt="Qdine" style={{ width: '100%', height: '100%', objectFit: 'cover', transform: 'scale(1.3)' }} />
                </div>
                <div style={{ maxWidth: '85%', flex: 1, paddingTop: '2px' }}>
                  <AgentTimeline
                    steps={liveSteps.length > 0 ? liveSteps : [{ id: 'understand', label: activeToolStep || 'Understanding your request', status: 'running' }]}
                    primaryColor={primaryColor}
                    collapsible={false}
                  />
                  {streamingText && (
                    <div style={{
                      marginTop: '6px',
                      padding: '8px 12px',
                      borderRadius: '14px 14px 14px 2px',
                      background: '#FFFFFF',
                      border: '1px solid #E2E8F0',
                    }}>
                      <StructuredResponseRenderer content={streamingText} primaryColor={primaryColor} />
                    </div>
                  )}
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Credits Exhausted Alert Banner */}
          {isCreditsExhausted && (
            <div style={{
              padding: '10px 14px',
              background: '#FEF2F2',
              borderTop: '1px solid #FEE2E2',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              color: '#991B1B'
            }}>
              <div style={{
                width: '26px',
                height: '26px',
                borderRadius: '50%',
                background: '#FEE2E2',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0
              }}>
                <Lock size={14} color="#DC2626" />
              </div>
              <div style={{ flex: 1, fontSize: '12px', lineHeight: 1.4, fontWeight: 600 }}>
                Credits used fully. If you want more, buy credits from admin. Credits reset every month.
              </div>
            </div>
          )}

          {/* Input Footer */}
          <div style={{
            padding: isExpanded ? '12px 24px 20px' : '10px 14px 14px',
            background: '#FFFFFF',
          }}>
            {(isListening || isTranscribing || voiceError) && (
              <div
                style={{
                  maxWidth: isExpanded ? '720px' : '100%',
                  margin: '0 auto 8px',
                  padding: '6px 12px',
                  borderRadius: '10px',
                  fontSize: '12px',
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                  background: voiceError ? '#FEF2F2' : '#EFF6FF',
                  color: voiceError ? '#DC2626' : '#1D4ED8',
                  border: voiceError ? '1px solid #FECACA' : '1px solid #BFDBFE',
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  {isListening && (
                    <span
                      style={{
                        width: '8px',
                        height: '8px',
                        borderRadius: '50%',
                        background: '#EF4444',
                        display: 'inline-block',
                      }}
                    />
                  )}
                  {isTranscribing
                    ? 'Transcribing voice query...'
                    : isListening
                      ? 'Listening... Speak your question (click mic to stop)'
                      : voiceError}
                </span>
                {voiceError && (
                  <button
                    type="button"
                    onClick={clearVoiceError}
                    style={{ background: 'none', border: 'none', color: '#DC2626', cursor: 'pointer', padding: 0 }}
                    aria-label="Dismiss voice error"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            )}
            <div
              onClick={() => inputRef.current?.focus()}
              style={{
                maxWidth: isExpanded ? '720px' : '100%',
                margin: '0 auto',
                borderRadius: '20px',
                border: isListening ? '1.5px solid #EF4444' : '1px solid #E2E8F0',
                background: isCreditsExhausted ? '#F1F5F9' : '#F8FAFC',
                padding: '12px 14px',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
                transition: 'border-color 0.15s ease, max-width 0.38s cubic-bezier(0.16, 1, 0.3, 1)',
              }}
            >
              <input
                ref={inputRef}
                type="text"
                autoFocus
                value={inputMessage}
                onChange={(e) => setInputMessage(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && !isCreditsExhausted && handleSendMessage()}
                placeholder={
                  isCreditsExhausted
                    ? 'Credits used fully. Contact admin for credits.'
                    : isListening
                      ? 'Listening... speak now'
                      : 'Ask Qdine AI...'
                }
                disabled={loading || isCreditsExhausted}
                style={{
                  width: '100%',
                  border: 'none',
                  fontSize: '13.5px',
                  outline: 'none',
                  background: 'transparent',
                  color: isCreditsExhausted ? '#94A3B8' : '#0F172A',
                  cursor: isCreditsExhausted ? 'not-allowed' : 'text',
                }}
              />

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span
                  style={{
                    fontSize: '11.5px',
                    fontWeight: 600,
                    color: '#64748B',
                    background: '#FFFFFF',
                    border: '1px solid #E2E8F0',
                    borderRadius: '9999px',
                    padding: '3px 10px',
                  }}
                >
                  @ {restaurant?.name || 'Restaurant'}
                </span>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  {isVoiceSupported && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleToggleVoice();
                      }}
                      disabled={loading || isCreditsExhausted || isTranscribing}
                      style={{
                        width: '32px',
                        height: '32px',
                        borderRadius: '50%',
                        background: isListening ? '#EF4444' : '#FFFFFF',
                        color: isListening ? '#FFFFFF' : '#475569',
                        border: isListening ? 'none' : '1px solid #CBD5E1',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: loading || isCreditsExhausted || isTranscribing ? 'not-allowed' : 'pointer',
                        transition: 'all 0.15s ease',
                      }}
                      title={isListening ? 'Stop Voice Input' : 'Voice Query (Speak)'}
                      aria-label={isListening ? 'Stop Voice Input' : 'Voice Query'}
                    >
                      {isTranscribing ? (
                        <Loader2 size={15} className="animate-spin" />
                      ) : isListening ? (
                        <MicOff size={15} />
                      ) : (
                        <Mic size={15} />
                      )}
                    </button>
                  )}

                  <button
                    onClick={() => handleSendMessage()}
                    disabled={loading || !inputMessage.trim() || isCreditsExhausted}
                    style={{
                      width: '32px',
                      height: '32px',
                      borderRadius: '50%',
                      background: loading || !inputMessage.trim() || isCreditsExhausted ? '#CBD5E1' : primaryColor,
                      color: '#FFFFFF',
                      border: 'none',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: loading || !inputMessage.trim() || isCreditsExhausted ? 'not-allowed' : 'pointer',
                      transition: 'background 0.15s ease',
                    }}
                    title="Send"
                    aria-label="Send"
                  >
                    <ArrowUp size={16} />
                  </button>
                </div>
              </div>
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
        .ai-analyst-hover-btn.ai-hidden-bottom {
          opacity: 0 !important;
          visibility: hidden !important;
          pointer-events: none !important;
          transform: translateY(20px) scale(0.9) !important;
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
          max-width: 100vw;
          max-height: 100vh;
          z-index: 9999;
          font-family: inherit;
          transform-origin: bottom right;
          will-change: width, height;
          transition:
            width 0.42s cubic-bezier(0.16, 1, 0.3, 1),
            height 0.42s cubic-bezier(0.16, 1, 0.3, 1);
        }
        .ai-panel-wrap.expanded {
          bottom: 20px;
          right: 20px;
          width: calc(100vw - 240px);
          height: calc(100vh - 40px);
        }
        body:has(.sidebar.collapsed) .ai-panel-wrap.expanded {
          width: calc(100vw - 108px);
        }
        body:has(.sidebar.maximized-hidden) .ai-panel-wrap.expanded {
          width: calc(100vw - 40px);
        }
        @media (max-width: 768px) {
          .ai-panel-wrap.expanded {
            bottom: 12px;
            right: 12px;
            width: calc(100vw - 24px);
            height: calc(100vh - 24px);
          }
        }
        .ai-panel-wrap {
          position: fixed;
          bottom: 20px;
          right: 20px;
          width: 420px;
          height: 560px;
          max-width: calc(100vw - 32px);
          max-height: calc(100vh - 40px);
          z-index: 9999;
          font-family: inherit;
          will-change: width, height;
          transition:
            width 0.28s cubic-bezier(0.22, 1, 0.36, 1),
            height 0.28s cubic-bezier(0.22, 1, 0.36, 1);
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
          .ai-panel-wrap.expanded {
            bottom: 12px;
            right: 12px;
            width: calc(100vw - 24px);
            height: calc(100vh - 24px);
            max-width: none;
            max-height: none;
          }
        }
        @keyframes slideUp {
          from { opacity: 0; transform: translateY(20px) scale(0.95); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
        @keyframes spin {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }
        @keyframes subtlePulse {
          0% { transform: scale(0.95); box-shadow: 0 0 0 0 rgba(52, 211, 153, 0.7); }
          70% { transform: scale(1.1); box-shadow: 0 0 0 6px rgba(52, 211, 153, 0); }
          100% { transform: scale(0.95); box-shadow: 0 0 0 0 rgba(52, 211, 153, 0); }
        }
        @keyframes animatedBorder {
          0% { background-position: 0% 50%; }
          50% { background-position: 100% 50%; }
          100% { background-position: 0% 50%; }
        }
      `}</style>
    </>
  );
}
