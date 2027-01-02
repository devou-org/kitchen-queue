'use client';

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useParams } from 'next/navigation';
import { useChat } from '@ai-sdk/react';
import {
  DefaultChatTransport,
  isFileUIPart,
  isToolUIPart,
  lastAssistantMessageIsCompleteWithApprovalResponses,
} from 'ai';
import {
  Bot,
  Sparkles,
  Trash2,
  X,
  Maximize2,
  Minimize2,
  User,
  Lock,
  ArrowUp,
  Square,
  Copy,
  Check,
  Plus,
  ChevronDown,
  Search,
} from 'lucide-react';
import { useRestaurant } from '@/hooks/useRestaurant';
import { AICreditProgressBar, AICreditData } from './AICreditProgressBar';
import { GenerativeToolRenderer } from './GenerativeToolRenderer';
import { MarkdownRenderer } from './MarkdownRenderer';
import { StepTimeline } from './StepTimeline';
import { VoiceInputButton } from './VoiceInputButton';

const QDINE_LOGO_URL = 'https://ik.imagekit.io/j2q8x5lu0/products/sb/WhatsApp_Image_2026-12-27_at_1.13.04_PM_o4rpko5WW.jpeg';

const QUICK_PROMPTS = [
  'How much did we sell yesterday vs today?',
  'What are our top 5 best selling items this week?',
  'What time of day do we make the most sales?',
];

interface ConversationItem {
  id: string;
  title: string;
  updated_at: string;
}

interface AttachedImage {
  name: string;
  mediaType: string;
  dataUrl: string;
}

function QdineAvatar({
  size,
  primaryColor,
}: {
  size: number;
  primaryColor: string;
}) {
  return (
    <div
      style={{
        width: `${size}px`,
        height: `${size}px`,
        borderRadius: '50%',
        background: primaryColor,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        flexShrink: 0,
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={QDINE_LOGO_URL}
        alt="Qdine"
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          transform: 'none',
        }}
      />
    </div>
  );
}

export function AIAnalystWidget({
  defaultOpen = false,
  open,
  onOpenChange,
  queuedPrompt,
  onQueuedPromptConsumed,
  showFloatingTrigger = true,
}: {
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (nextOpen: boolean) => void;
  queuedPrompt?: string | null;
  onQueuedPromptConsumed?: () => void;
  showFloatingTrigger?: boolean;
}) {
  const { slug } = useParams();
  const slugStr = Array.isArray(slug) ? slug[0] : slug;
  const { restaurant } = useRestaurant();
  const primaryColor = restaurant?.primary_color || '#059669';

  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const isOpen = open !== undefined ? open : internalOpen;
  const setIsOpen = useCallback(
    (next: boolean) => {
      if (open === undefined) {
        setInternalOpen(next);
      }
      onOpenChange?.(next);
    },
    [open, onOpenChange]
  );
  const [isExpanded, setIsExpanded] = useState(false);
  const [inputMessage, setInputMessage] = useState('');
  const [creditData, setCreditData] = useState<AICreditData | null>(null);
  const [loadingCredit, setLoadingCredit] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [attachedImage, setAttachedImage] = useState<AttachedImage | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isVoiceListening, setIsVoiceListening] = useState(false);
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string>(() =>
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `conv-${Date.now()}`
  );
  const [historyMenuOpen, setHistoryMenuOpen] = useState(false);
  const [historySearch, setHistorySearch] = useState('');

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const historyLoadedSlugRef = useRef<string | null>(null);
  const historyDropdownRef = useRef<HTMLDivElement>(null);
  const activeSessionIdRef = useRef<string>(activeSessionId);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [inputMessage]);

  useEffect(() => {
    activeSessionIdRef.current = activeSessionId;
  }, [activeSessionId]);

  const fetchCreditData = useCallback(async () => {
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
  }, [slugStr]);

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: '/api/ai/chat',
        headers: (): Record<string, string> => (slugStr ? { 'x-restaurant-slug': slugStr } : {}),
        body: () => ({ sessionId: activeSessionIdRef.current }),
      }),
    [slugStr]
  );

  const refreshConversations = useCallback(async () => {
    if (!slugStr) return;
    try {
      const res = await fetch(
        `/api/ai/history?sessionId=${encodeURIComponent(activeSessionIdRef.current)}`,
        {
          headers: { 'x-restaurant-slug': slugStr },
          cache: 'no-store',
        }
      );
      const data = await res.json();
      if (data?.success && Array.isArray(data.conversations)) {
        setConversations(data.conversations);
      }
    } catch {
      // ignore refresh errors
    }
  }, [slugStr]);

  const {
    messages,
    setMessages,
    sendMessage,
    stop,
    addToolApprovalResponse,
    status,
    error,
    clearError,
  } = useChat({
    transport,
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses,
    onFinish: () => {
      fetchCreditData();
      refreshConversations();
    },
  });

  const isLoading = status === 'submitted' || status === 'streaming';

  useEffect(() => {
    if (!historyMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (
        historyDropdownRef.current &&
        !historyDropdownRef.current.contains(e.target as Node)
      ) {
        setHistoryMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setHistoryMenuOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [historyMenuOpen]);

  useEffect(() => {
    if (!slugStr || !isOpen) return;
    if (historyLoadedSlugRef.current === slugStr) return;

    let cancelled = false;
    historyLoadedSlugRef.current = slugStr;

    fetch('/api/ai/history', {
      headers: { 'x-restaurant-slug': slugStr },
      cache: 'no-store',
    })
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        if (data?.success) {
          if (Array.isArray(data.conversations)) {
            setConversations(data.conversations);
          }
          if (data.activeSessionId) {
            activeSessionIdRef.current = data.activeSessionId;
            setActiveSessionId(data.activeSessionId);
          }
          if (Array.isArray(data.messages) && data.messages.length > 0) {
            setMessages((prev) => (prev.length === 0 ? data.messages : prev));
          }
        }
      })
      .catch((err) => {
        console.error('Failed to load AI chat history:', err);
      });

    return () => {
      cancelled = true;
    };
  }, [slugStr, isOpen, setMessages]);

  const handleNewConversation = useCallback(() => {
    stop();
    clearError();
    const nextId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `conv-${Date.now()}`;
    activeSessionIdRef.current = nextId;
    setActiveSessionId(nextId);
    setMessages([]);
    setHistoryMenuOpen(false);
    setTimeout(() => inputRef.current?.focus(), 0);
  }, [stop, clearError, setMessages]);

  const handleSelectConversation = useCallback(
    async (sessionId: string) => {
      if (!slugStr) return;
      stop();
      clearError();
      activeSessionIdRef.current = sessionId;
      setActiveSessionId(sessionId);
      setHistoryMenuOpen(false);
      try {
        const res = await fetch(
          `/api/ai/history?sessionId=${encodeURIComponent(sessionId)}`,
          {
            headers: { 'x-restaurant-slug': slugStr },
            cache: 'no-store',
          }
        );
        const data = await res.json();
        if (data?.success && Array.isArray(data.messages)) {
          setMessages(data.messages);
        }
      } catch (err) {
        console.error('Failed to switch conversation:', err);
      }
    },
    [slugStr, stop, clearError, setMessages]
  );

  const handleDeleteConversation = useCallback(
    async (e: React.MouseEvent, sessionId: string) => {
      e.stopPropagation();
      if (!slugStr) return;
      try {
        await fetch(`/api/ai/history?sessionId=${encodeURIComponent(sessionId)}`, {
          method: 'DELETE',
          headers: { 'x-restaurant-slug': slugStr },
        });
        setConversations((prev) => prev.filter((c) => c.id !== sessionId));
        if (activeSessionIdRef.current === sessionId) {
          handleNewConversation();
        }
      } catch (err) {
        console.error('Failed to delete conversation:', err);
      }
    },
    [slugStr, handleNewConversation]
  );

  const activeConversationTitle = useMemo(() => {
    const found = conversations.find((c) => c.id === activeSessionId);
    return found?.title || 'New conversation';
  }, [conversations, activeSessionId]);

  const filteredConversations = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((c) => c.title.toLowerCase().includes(q));
  }, [conversations, historySearch]);

  useEffect(() => {
    if (slugStr && isOpen) {
      fetchCreditData();
    }
  }, [slugStr, isOpen, fetchCreditData]);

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

  useEffect(() => {
    if (isOpen && queuedPrompt && !isLoading) {
      const textToSend = queuedPrompt.trim();
      onQueuedPromptConsumed?.();
      if (textToSend) {
        clearError();
        sendMessage({ text: textToSend });
      }
    }
  }, [isOpen, queuedPrompt, isLoading, onQueuedPromptConsumed, clearError, sendMessage]);

  const handleImageFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setUploadError('Please select a valid image file (JPEG, PNG, or WebP).');
      return;
    }

    setUploadError(null);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read image file.'));
        reader.readAsDataURL(file);
      });
      setAttachedImage({
        name: file.name,
        mediaType: file.type || 'image/jpeg',
        dataUrl,
      });
      inputRef.current?.focus();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Failed to attach image.');
    }
  };

  const handleSend = (text?: string) => {
    if (isLoading) return;

    const currentAttachment = !text ? attachedImage : null;
    const rawPrompt = (text ?? inputMessage).trim();

    if (!rawPrompt && !currentAttachment) return;

    clearError();
    setUploadError(null);

    if (!text) {
      setInputMessage('');
      setAttachedImage(null);
    }

    if (currentAttachment) {
      const promptText =
        rawPrompt ||
        'Analyze this image, detect what it is (menu, expense receipt/bill, inventory/stock sheet, supplier card, or recipe), extract all entries, and prepare the appropriate action or bulk update.';

      sendMessage({
        text: promptText,
        files: [
          {
            type: 'file',
            mediaType: currentAttachment.mediaType,
            filename: currentAttachment.name,
            url: currentAttachment.dataUrl,
          },
        ],
      });
      return;
    }

    sendMessage({ text: rawPrompt });
  };

  const handleCopyMessage = (id: string, parts: typeof messages[number]['parts']) => {
    const text = parts
      .filter((p): p is Extract<typeof p, { type: 'text' }> => p.type === 'text' && Boolean(p.text))
      .map((p) => p.text)
      .join('\n\n');
    if (!text) return;
    navigator.clipboard?.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1600);
  };

  const creditsExhausted = Boolean(
    creditData &&
      (creditData.remaining_credits <= 0 ||
        creditData.used_credits >= creditData.allocated_credits)
  );

  const lastMessage = messages[messages.length - 1];
  const lastUserHasFile = Boolean(
    lastMessage?.role === 'user' && lastMessage.parts.some((p) => isFileUIPart(p))
  );
  const showSubmittedTimeline =
    lastMessage?.role === 'user' && (status === 'submitted' || status === 'streaming');

  const canSend = Boolean(inputMessage.trim() || attachedImage);

  return (
    <>
      {/* Floating Pill Launcher Button */}
      {!isOpen && showFloatingTrigger && (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          className="ai-analyst-pill-btn"
          style={{
            position: 'fixed',
            bottom: '22px',
            right: '24px',
            zIndex: 9998,
            height: '44px',
            padding: '0 16px',
            borderRadius: '9999px',
            border: `2px solid ${primaryColor}`,
            background: '#FFFFFF',
            color: '#0F172A',
            boxShadow: '0 8px 24px rgba(15, 23, 42, 0.12)',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '7px',
            fontSize: '14px',
            fontWeight: 700,
            letterSpacing: '-0.01em',
            transition: 'transform 0.2s ease, box-shadow 0.2s ease',
          }}
          aria-label="Open AI Analyst"
        >
          <Sparkles size={16} fill={primaryColor} color={primaryColor} />
          <span>AI</span>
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
          role="dialog"
          aria-modal="true"
          className={`ai-panel-wrap ${isExpanded ? 'expanded' : ''}`}
          style={{
            display: 'flex',
            flexDirection: 'column',
            borderRadius: '20px',
            background: '#FFFFFF',
            border: '1px solid #E2E8F0',
            boxShadow: '0 24px 64px rgba(15, 23, 42, 0.16)',
            overflow: 'hidden',
          }}
        >
          {/* Clean White Header */}
          <div
            style={{
              padding: '10px 14px',
              background: '#FFFFFF',
              borderBottom: '1px solid #F1F5F9',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              position: 'relative',
              zIndex: 20,
            }}
          >
            {/* Left: Conversation Switcher Dropdown */}
            <div ref={historyDropdownRef} style={{ position: 'relative', minWidth: 0, flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                <button
                  type="button"
                  onClick={() => setHistoryMenuOpen((v) => !v)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '5px 8px',
                    borderRadius: '8px',
                    border: 'none',
                    background: historyMenuOpen ? '#F1F5F9' : 'transparent',
                    color: '#0F172A',
                    fontSize: '13.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    maxWidth: '240px',
                    minWidth: 0,
                  }}
                  title={activeConversationTitle}
                >
                  <span
                    style={{
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {activeConversationTitle}
                  </span>
                  <ChevronDown
                    size={15}
                    color="#475569"
                    style={{
                      flexShrink: 0,
                      transform: historyMenuOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                      transition: 'transform 0.15s ease',
                    }}
                  />
                </button>
                <AICreditProgressBar creditData={creditData} loading={loadingCredit} />
              </div>

              {historyMenuOpen && (
                <div
                  style={{
                    position: 'absolute',
                    top: 'calc(100% + 8px)',
                    left: 0,
                    width: '290px',
                    maxWidth: 'calc(100vw - 48px)',
                    background: '#FFFFFF',
                    border: '1px solid #E2E8F0',
                    borderRadius: '14px',
                    boxShadow: '0 16px 40px rgba(15, 23, 42, 0.14)',
                    padding: '10px',
                    zIndex: 50,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      padding: '7px 10px',
                      borderRadius: '10px',
                      border: '1px solid #CBD5E1',
                      background: '#FFFFFF',
                      marginBottom: '8px',
                    }}
                  >
                    <input
                      type="text"
                      value={historySearch}
                      onChange={(e) => setHistorySearch(e.target.value)}
                      placeholder="Search..."
                      autoFocus
                      style={{
                        flex: 1,
                        border: 'none',
                        outline: 'none',
                        background: 'transparent',
                        fontSize: '13px',
                        color: '#0F172A',
                        minWidth: 0,
                      }}
                    />
                    <Search size={15} color="#64748B" style={{ flexShrink: 0 }} />
                  </div>

                  <div style={{ maxHeight: '220px', overflowY: 'auto' }}>
                    {filteredConversations.length === 0 ? (
                      <div
                        style={{
                          padding: '10px 8px',
                          fontSize: '12.5px',
                          color: '#64748B',
                          fontWeight: 500,
                        }}
                      >
                        No conversations yet
                      </div>
                    ) : (
                      filteredConversations.map((conv) => {
                        const isActive = conv.id === activeSessionId;
                        return (
                          <div
                            key={conv.id}
                            onClick={() => handleSelectConversation(conv.id)}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                handleSelectConversation(conv.id);
                              }
                            }}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '8px',
                              padding: '7px 8px',
                              borderRadius: '8px',
                              cursor: 'pointer',
                              background: isActive ? '#F1F5F9' : 'transparent',
                              color: '#0F172A',
                              fontSize: '12.5px',
                              fontWeight: isActive ? 700 : 500,
                            }}
                          >
                            <span
                              style={{
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                                minWidth: 0,
                              }}
                            >
                              {conv.title}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => handleDeleteConversation(e, conv.id)}
                              title="Delete conversation"
                              aria-label="Delete conversation"
                              style={{
                                border: 'none',
                                background: 'transparent',
                                color: '#94A3B8',
                                cursor: 'pointer',
                                padding: '2px',
                                display: 'flex',
                                alignItems: 'center',
                                flexShrink: 0,
                              }}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Right: New (+), Expand, Close */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
              <button
                type="button"
                onClick={handleNewConversation}
                title="New conversation"
                aria-label="New conversation"
                style={{
                  width: '30px',
                  height: '30px',
                  borderRadius: '8px',
                  border: 'none',
                  background: 'transparent',
                  color: '#475569',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Plus size={16} />
              </button>

              <button
                type="button"
                className="ai-expand-btn"
                onClick={() => setIsExpanded((v) => !v)}
                title={isExpanded ? 'Collapse' : 'Expand'}
                aria-label={isExpanded ? 'Collapse' : 'Expand'}
                style={{
                  width: '30px',
                  height: '30px',
                  borderRadius: '8px',
                  border: 'none',
                  background: 'transparent',
                  color: '#475569',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {isExpanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
              </button>

              <button
                type="button"
                onClick={() => setIsOpen(false)}
                title="Close"
                aria-label="Close"
                style={{
                  width: '30px',
                  height: '30px',
                  borderRadius: '8px',
                  border: 'none',
                  background: 'transparent',
                  color: '#475569',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <X size={16} />
              </button>
            </div>
          </div>

          {/* Messages / Empty Area */}
          <div
            className="selectable-text"
            style={{
              flex: 1,
              overflowY: 'auto',
              padding: '20px 18px',
              display: 'flex',
              flexDirection: 'column',
              gap: '18px',
              background: '#FFFFFF',
              userSelect: 'text',
              WebkitUserSelect: 'text',
            }}
          >
            {messages.length === 0 ? (
              <div
                style={{
                  flex: 1,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  textAlign: 'center',
                  padding: '12px 6px',
                }}
              >
                <div style={{ marginBottom: '16px', boxShadow: `0 6px 18px ${primaryColor}33`, borderRadius: '50%' }}>
                  <QdineAvatar size={52} primaryColor={primaryColor} />
                </div>

                <h3
                  style={{
                    margin: '0 0 8px 0',
                    fontSize: '18px',
                    fontWeight: 800,
                    color: '#0F172A',
                    letterSpacing: '-0.02em',
                  }}
                >
                  How can I help you today?
                </h3>
                <p
                  style={{
                    margin: '0 0 22px 0',
                    fontSize: '13px',
                    color: '#64748B',
                    lineHeight: 1.5,
                    maxWidth: '300px',
                  }}
                >
                  Ask about sales, peak hours, menu products, orders, tables, inventory—or attach any menu, receipt, or bill image.
                </p>

                <div
                  style={{
                    width: '100%',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '10px',
                  }}
                >
                  {QUICK_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      className="ai-prompt-pill"
                      onClick={() => handleSend(prompt)}
                      disabled={creditsExhausted || isLoading}
                      style={{
                        width: '100%',
                        textAlign: 'left',
                        padding: '13px 16px',
                        borderRadius: '14px',
                        border: '1px solid #E2E8F0',
                        background: '#FFFFFF',
                        color: '#334155',
                        fontSize: '13px',
                        fontWeight: 500,
                        cursor: 'pointer',
                        transition: 'border-color 0.15s ease, box-shadow 0.15s ease',
                      }}
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg, mIdx) => {
                const isUser = msg.role === 'user';
                const isLastAssistant = !isUser && mIdx === messages.length - 1;
                const hasText = msg.parts.some(
                  (p) => p.type === 'text' && p.text.trim().length > 0
                );

                if (isUser) {
                  const fileParts = msg.parts.filter(isFileUIPart);
                  const userText = msg.parts
                    .filter((p): p is Extract<typeof p, { type: 'text' }> => p.type === 'text')
                    .map((p) => p.text)
                    .join('\n');

                  return (
                    <div
                      key={msg.id}
                      style={{
                        display: 'flex',
                        alignItems: 'flex-end',
                        justifyContent: 'flex-end',
                        gap: '8px',
                      }}
                    >
                      <div
                        style={{
                          maxWidth: '82%',
                          padding: '9px 14px',
                          borderRadius: '18px',
                          background: primaryColor,
                          color: '#FFFFFF',
                          fontSize: '13px',
                          fontWeight: 500,
                          lineHeight: 1.45,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '8px',
                        }}
                      >
                        {fileParts.map((fp, idx) => (
                          <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={fp.url}
                              alt={fp.filename || 'Uploaded image'}
                              style={{
                                width: '48px',
                                height: '48px',
                                borderRadius: '8px',
                                objectFit: 'cover',
                                border: '1px solid rgba(255,255,255,0.35)',
                              }}
                            />
                            {fp.filename && (
                              <span style={{ fontSize: '11.5px', fontWeight: 700, opacity: 0.92 }}>
                                {fp.filename}
                              </span>
                            )}
                          </div>
                        ))}
                        {userText && <span>{userText}</span>}
                      </div>
                      <div
                        style={{
                          width: '26px',
                          height: '26px',
                          borderRadius: '50%',
                          background: '#F1F5F9',
                          border: '1px solid #E2E8F0',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                          color: '#475569',
                        }}
                      >
                        {restaurant?.logo_url ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={restaurant.logo_url}
                            alt="Store"
                            style={{ width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover' }}
                          />
                        ) : (
                          <User size={13} />
                        )}
                      </div>
                    </div>
                  );
                }

                // Hide earlier assistant message only when it is a superseded approval bubble
                // (no text of its own, contains an approval tool call re-emitted in the next assistant message)
                const nextMsg = mIdx + 1 < messages.length ? messages[mIdx + 1] : null;
                if (nextMsg?.role === 'assistant' && !hasText) {
                  const nextToolIds = new Set(
                    nextMsg.parts
                      .filter((p) => isToolUIPart(p) && Boolean((p as { toolCallId?: string }).toolCallId))
                      .map((p) => (p as { toolCallId: string }).toolCallId)
                  );
                  const isSupersededApproval = msg.parts.some((p) => {
                    if (!isToolUIPart(p)) return false;
                    const toolPart = p as { toolCallId?: string; state?: string; approval?: unknown };
                    const isApprovalPart =
                      toolPart.state === 'approval-requested' ||
                      toolPart.state === 'approval-responded' ||
                      Boolean(toolPart.approval);
                    return isApprovalPart && Boolean(toolPart.toolCallId && nextToolIds.has(toolPart.toolCallId));
                  });
                  if (isSupersededApproval) {
                    return null;
                  }
                }

                const prevMsg = mIdx > 0 ? messages[mIdx - 1] : null;
                const prevHasFile = Boolean(
                  prevMsg?.role === 'user' && prevMsg.parts.some((p) => isFileUIPart(p))
                );

                return (
                  <div
                    key={msg.id}
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '10px',
                      width: '100%',
                    }}
                  >
                    <div style={{ marginTop: '2px' }}>
                      <QdineAvatar size={28} primaryColor={primaryColor} />
                    </div>

                    <div style={{ flex: 1, minWidth: 0 }}>
                      <StepTimeline
                        parts={msg.parts}
                        customSteps={
                          prevHasFile
                            ? [
                                {
                                  id: 'analyze-image',
                                  label: 'Analyzed uploaded image',
                                  status: 'done',
                                  rightText: 'Ready',
                                },
                              ]
                            : undefined
                        }
                        isActiveStreaming={isLastAssistant && isLoading}
                        primaryColor={primaryColor}
                      />

                      {msg.parts.map((part, idx) => {
                        if (isToolUIPart(part)) {
                          return (
                            <GenerativeToolRenderer
                              key={part.toolCallId || idx}
                              part={part}
                              primaryColor={primaryColor}
                              onApprove={(id) => addToolApprovalResponse({ id, approved: true })}
                              onDeny={(id) => addToolApprovalResponse({ id, approved: false })}
                            />
                          );
                        }
                        if (part.type === 'text' && part.text.trim()) {
                          const isPartStreaming =
                            isLastAssistant &&
                            status === 'streaming' &&
                            idx === msg.parts.length - 1;
                          return (
                            <div key={idx} style={{ marginTop: '8px' }}>
                              <MarkdownRenderer
                                content={part.text}
                                isStreaming={isPartStreaming}
                              />
                            </div>
                          );
                        }
                        return null;
                      })}

                      {hasText && !(isLastAssistant && isLoading) && (
                        <div style={{ marginTop: '6px', display: 'flex', justifyContent: 'flex-end' }}>
                          <button
                            type="button"
                            onClick={() => handleCopyMessage(msg.id, msg.parts)}
                            title="Copy response"
                            style={{
                              border: 'none',
                              background: 'transparent',
                              color: '#94A3B8',
                              cursor: 'pointer',
                              padding: '2px 4px',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              fontSize: '11px',
                            }}
                          >
                            {copiedId === msg.id ? (
                              <>
                                <Check size={12} color={primaryColor} />
                                <span style={{ color: primaryColor }}>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy size={12} />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}

            {/* Immediate Thinking Steps while awaiting first assistant stream */}
            {showSubmittedTimeline && (
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', width: '100%' }}>
                <div style={{ marginTop: '2px' }}>
                  <QdineAvatar size={28} primaryColor={primaryColor} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <StepTimeline
                    customSteps={
                      lastUserHasFile
                        ? [
                            {
                              id: 'analyze-image',
                              label: 'Analyzing uploaded image & detecting type',
                              status: 'running',
                              rightText: 'Scanning',
                            },
                          ]
                        : undefined
                    }
                    isSubmittedOnly
                    primaryColor={primaryColor}
                  />
                </div>
              </div>
            )}

            {(error || uploadError) && (
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: '12px',
                  background: '#FEF2F2',
                  border: '1px solid #FECACA',
                  color: '#991B1B',
                  fontSize: '12.5px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '10px',
                }}
              >
                <span>
                  {(() => {
                    const raw = uploadError || error?.message || '';
                    if (!raw) return 'Something went wrong. Please try again.';
                    let msg = raw;
                    if (raw.trim().startsWith('{')) {
                      try {
                        const parsed = JSON.parse(raw) as { error?: string; message?: string };
                        msg = parsed.error || parsed.message || raw;
                      } catch {
                        // keep raw string
                      }
                    }
                    const lower = msg.toLowerCase();
                    if (
                      lower.includes('429') ||
                      lower.includes('503') ||
                      lower.includes('resource_exhausted') ||
                      lower.includes('high demand') ||
                      lower.includes('overloaded') ||
                      lower.includes('unavailable')
                    ) {
                      return 'The AI is experiencing high demand right now. Please check back in a few minutes.';
                    }
                    return msg;
                  })()}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setUploadError(null);
                    clearError();
                  }}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: '#991B1B',
                    fontWeight: 700,
                    fontSize: '11.5px',
                    cursor: 'pointer',
                  }}
                >
                  Dismiss
                </button>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Rounded Input Composer */}
          <div style={{ padding: '10px 14px 14px 14px', background: '#FFFFFF' }}>
            {creditsExhausted ? (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '12px 14px',
                  borderRadius: '14px',
                  background: '#FEF2F2',
                  border: '1px solid #FECACA',
                  color: '#991B1B',
                  fontSize: '12px',
                  fontWeight: 600,
                }}
              >
                <Lock size={14} />
                <span>Monthly AI credits exhausted. Upgrade or contact admin.</span>
              </div>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSend();
                }}
                style={{
                  borderRadius: '18px',
                  border: '1px solid #E2E8F0',
                  background: '#F8FAFC',
                  padding: '10px 12px 10px 14px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                {/* Pending Attached Image Preview Chip */}
                {attachedImage && (
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '8px',
                      alignSelf: 'flex-start',
                      padding: '4px 8px 4px 4px',
                      borderRadius: '10px',
                      background: '#FFFFFF',
                      border: '1px solid #E2E8F0',
                    }}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={attachedImage.dataUrl}
                      alt={attachedImage.name}
                      style={{
                        width: '32px',
                        height: '32px',
                        borderRadius: '7px',
                        objectFit: 'cover',
                      }}
                    />
                    <span
                      style={{
                        fontSize: '12px',
                        fontWeight: 600,
                        color: '#334155',
                        maxWidth: '180px',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {attachedImage.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => setAttachedImage(null)}
                      title="Remove image"
                      style={{
                        border: 'none',
                        background: '#F1F5F9',
                        color: '#64748B',
                        width: '18px',
                        height: '18px',
                        borderRadius: '50%',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: 0,
                      }}
                    >
                      <X size={11} />
                    </button>
                  </div>
                )}

                <textarea
                  ref={inputRef}
                  rows={1}
                  value={inputMessage}
                  onChange={(e) => setInputMessage(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
                    if (e.ctrlKey && e.shiftKey) {
                      e.preventDefault();
                      const el = e.currentTarget;
                      const start = el.selectionStart ?? inputMessage.length;
                      const end = el.selectionEnd ?? inputMessage.length;
                      const next = inputMessage.slice(0, start) + '\n' + inputMessage.slice(end);
                      setInputMessage(next);
                      requestAnimationFrame(() => {
                        el.selectionStart = el.selectionEnd = start + 1;
                      });
                      return;
                    }
                    if (!e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
                      e.preventDefault();
                      handleSend();
                    }
                  }}
                  placeholder={
                    isVoiceListening
                      ? 'Listening (English)...'
                      : attachedImage
                      ? 'Add instructions (or press Send to auto-detect)...'
                      : 'Ask Qdine AI...'
                  }
                  disabled={isLoading}
                  style={{
                    width: '100%',
                    border: 'none',
                    background: 'transparent',
                    fontSize: '13.5px',
                    lineHeight: 1.45,
                    outline: 'none',
                    color: '#0F172A',
                    resize: 'none',
                    maxHeight: '120px',
                    overflowY: 'auto',
                    fontFamily: 'inherit',
                  }}
                />

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/*"
                  onChange={handleImageFileSelected}
                  style={{ display: 'none' }}
                />

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={isLoading}
                      title="Attach image (menu, receipt, bill, inventory)"
                      aria-label="Attach image"
                      style={{
                        width: '28px',
                        height: '28px',
                        borderRadius: '50%',
                        border: '1px solid #E2E8F0',
                        background: '#FFFFFF',
                        color: '#475569',
                        cursor: isLoading ? 'not-allowed' : 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Plus size={15} />
                    </button>

                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        padding: '4px 11px',
                        borderRadius: '999px',
                        border: '1px solid #E2E8F0',
                        background: '#FFFFFF',
                        fontSize: '12px',
                        fontWeight: 600,
                        color: '#64748B',
                      }}
                    >
                      @ Qdine
                    </span>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <VoiceInputButton
                      baseText={inputMessage}
                      onTranscriptChange={(nextText) => {
                        setUploadError(null);
                        setInputMessage(nextText);
                      }}
                      onError={(msg) => setUploadError(msg)}
                      onListeningChange={(listening) => {
                        setIsVoiceListening(listening);
                        if (!listening) {
                          setTimeout(() => inputRef.current?.focus(), 0);
                        }
                      }}
                      disabled={isLoading || !isOpen}
                      lang="en-IN"
                    />

                    {isLoading ? (
                      <button
                        type="button"
                        onClick={() => stop()}
                        style={{
                          width: '32px',
                          height: '32px',
                          borderRadius: '50%',
                          border: 'none',
                          background: '#FEE2E2',
                          color: '#DC2626',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                        title="Stop generating"
                        aria-label="Stop generating"
                      >
                        <Square size={12} fill="#DC2626" />
                      </button>
                    ) : (
                      <button
                        type="submit"
                        disabled={!canSend}
                        style={{
                          width: '32px',
                          height: '32px',
                          borderRadius: '50%',
                          border: 'none',
                          background: !canSend ? '#CBD5E1' : primaryColor,
                          color: '#FFFFFF',
                          cursor: !canSend ? 'not-allowed' : 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          transition: 'background 0.15s ease',
                        }}
                        aria-label="Send message"
                      >
                        <ArrowUp size={15} />
                      </button>
                    )}
                  </div>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      <style jsx global>{`
        .ai-analyst-pill-btn:hover {
          transform: translateY(-2px);
          box-shadow: 0 10px 28px rgba(15, 23, 42, 0.22) !important;
        }
        .ai-prompt-pill:hover:not(:disabled) {
          border-color: ${primaryColor}88 !important;
          box-shadow: 0 3px 10px rgba(15, 23, 42, 0.05);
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
          height: min(610px, calc(100vh - 40px));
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
        @keyframes aiShimmer {
          0% { background-position: 200% 0; }
          100% { background-position: -200% 0; }
        }
        @keyframes aiCursorBlink {
          0%, 50% { opacity: 1; }
          51%, 100% { opacity: 0; }
        }
        @keyframes spin {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }
      `}</style>
    </>
  );
}
