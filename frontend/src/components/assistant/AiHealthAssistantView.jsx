import { useEffect, useRef, useState } from 'react';

const STARTER_PROMPTS = [
  { label: 'Blood Compatibility', prompt: 'Who can donate blood to AB+ and who can receive O- blood?' },
  { label: 'Donation Prep', prompt: 'What should I eat and avoid before donating blood?' },
  { label: 'Health & Nutrition', prompt: 'What iron-rich foods help support healthy hemoglobin levels?' },
  { label: 'First Aid', prompt: 'What are the basic first-aid steps for mild heat exhaustion?' },
  { label: 'Science & Tech', prompt: 'Explain how mRNA vaccines work in simple terms.' },
  { label: 'Coding Help', prompt: 'Explain async/await in JavaScript with a short example.' }
];

function formatRelativeTime(dateInput) {
  if (!dateInput) return '';
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function renderInlineSegments(text, keyPrefix) {
  const parts = String(text).split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    const key = `${keyPrefix}-${idx}`;
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={key} style={{ color: '#fff', fontWeight: 700 }}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={key}
          style={{
            background: 'rgba(0, 210, 255, 0.12)',
            color: '#7ee7ff',
            padding: '0.1rem 0.35rem',
            borderRadius: '4px',
            fontFamily: 'monospace',
            fontSize: '0.88em'
          }}
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={key}>{part}</span>;
  });
}

function FormattedAiText({ text }) {
  const blocks = String(text || '').split(/(```[\s\S]*?```)/g);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', lineHeight: 1.6 }}>
      {blocks.map((block, bIdx) => {
        if (block.startsWith('```') && block.endsWith('```') && block.length >= 6) {
          const inner = block.slice(3, -3);
          const firstNewline = inner.indexOf('\n');
          const lang = firstNewline >= 0 ? inner.slice(0, firstNewline).trim() : '';
          const code = firstNewline >= 0 ? inner.slice(firstNewline + 1) : inner;
          return (
            <pre
              key={`code-${bIdx}`}
              style={{
                margin: '0.25rem 0',
                padding: '0.75rem 0.9rem',
                borderRadius: '8px',
                background: '#07090d',
                border: '1px solid rgba(255,255,255,0.1)',
                overflowX: 'auto',
                fontSize: '0.85rem',
                color: '#e5e7eb',
                fontFamily: 'monospace'
              }}
            >
              {lang && (
                <div style={{ fontSize: '0.7rem', color: '#00d2ff', marginBottom: '0.35rem', textTransform: 'uppercase' }}>
                  {lang}
                </div>
              )}
              <code>{code.trimEnd()}</code>
            </pre>
          );
        }

        const lines = block.split('\n');
        return lines.map((line, lIdx) => {
          const trimmed = line.trim();
          if (!trimmed) {
            return <div key={`sp-${bIdx}-${lIdx}`} style={{ height: '0.25rem' }} />;
          }
          if (trimmed.startsWith('### ')) {
            return (
              <div key={`h3-${bIdx}-${lIdx}`} style={{ fontWeight: 700, color: '#fff', fontSize: '1.02rem', marginTop: '0.25rem' }}>
                {renderInlineSegments(trimmed.slice(4), `h3-${bIdx}-${lIdx}`)}
              </div>
            );
          }
          if (trimmed.startsWith('## ')) {
            return (
              <div key={`h2-${bIdx}-${lIdx}`} style={{ fontWeight: 700, color: '#fff', fontSize: '1.08rem', marginTop: '0.25rem' }}>
                {renderInlineSegments(trimmed.slice(3), `h2-${bIdx}-${lIdx}`)}
              </div>
            );
          }
          return (
            <div key={`ln-${bIdx}-${lIdx}`}>
              {renderInlineSegments(line, `ln-${bIdx}-${lIdx}`)}
            </div>
          );
        });
      })}
    </div>
  );
}

export default function AiHealthAssistantView({ API_BASE, token, onUnauthorized }) {
  const [conversations, setConversations] = useState([]);
  const [activeConversationId, setActiveConversationId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [inputMessage, setInputMessage] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isLoadingList, setIsLoadingList] = useState(false);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [errorBanner, setErrorBanner] = useState(null);
  const [failedPrompt, setFailedPrompt] = useState('');
  const [copiedId, setCopiedId] = useState('');
  const [providerStatus, setProviderStatus] = useState(null);
  const [showMobileHistory, setShowMobileHistory] = useState(false);

  const messagesEndRef = useRef(null);

  const authHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`
  };

  const scrollToBottom = () => {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, isSending]);

  const fetchConversations = async () => {
    setIsLoadingList(true);
    try {
      const res = await fetch(`${API_BASE}/ai/conversations`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.status === 401) {
        onUnauthorized?.();
        return;
      }
      const data = await res.json();
      if (data?.success && Array.isArray(data.conversations)) {
        setConversations(data.conversations);
      }
    } catch {
      // Keep UI usable even if initial history load fails
    } finally {
      setIsLoadingList(false);
    }
  };

  useEffect(() => {
    if (!token) return;
    let cancelled = false;

    const loadInitial = async () => {
      try {
        const statusRes = await fetch(`${API_BASE}/ai/assistant/status`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (statusRes.status === 401) {
          onUnauthorized?.();
          return;
        }
        const statusData = await statusRes.json();
        if (!cancelled && statusData?.success) {
          setProviderStatus(statusData);
        }
      } catch {
        // Status indicator degrades gracefully
      }

      if (!cancelled) setIsLoadingList(true);
      try {
        const listRes = await fetch(`${API_BASE}/ai/conversations`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (listRes.status === 401) {
          onUnauthorized?.();
          return;
        }
        const listData = await listRes.json();
        if (!cancelled && listData?.success && Array.isArray(listData.conversations)) {
          setConversations(listData.conversations);
        }
      } catch {
        // Keep UI usable even if initial history load fails
      } finally {
        if (!cancelled) setIsLoadingList(false);
      }
    };

    loadInitial();
    return () => {
      cancelled = true;
    };
  }, [API_BASE, token, onUnauthorized]);

  const handleOpenConversation = async (convId) => {
    if (!convId || isSending) return;
    setIsLoadingMessages(true);
    setErrorBanner(null);
    setFailedPrompt('');
    setShowMobileHistory(false);
    try {
      const res = await fetch(`${API_BASE}/ai/conversations/${convId}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.status === 401) {
        onUnauthorized?.();
        return;
      }
      const data = await res.json();
      if (res.ok && data?.success && data.conversation) {
        setActiveConversationId(data.conversation.id || data.conversation._id);
        setMessages(Array.isArray(data.conversation.messages) ? data.conversation.messages : []);
      } else {
        setErrorBanner(data?.message || 'Unable to load the selected conversation.');
      }
    } catch {
      setErrorBanner('Network error loading conversation history.');
    } finally {
      setIsLoadingMessages(false);
    }
  };

  const handleNewChat = () => {
    if (isSending) return;
    setActiveConversationId(null);
    setMessages([]);
    setErrorBanner(null);
    setFailedPrompt('');
    setShowMobileHistory(false);
  };

  const handleDeleteConversation = async (e, convId) => {
    e.stopPropagation();
    if (isSending) return;
    try {
      const res = await fetch(`${API_BASE}/ai/conversations/${convId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.status === 401) {
        onUnauthorized?.();
        return;
      }
      const data = await res.json();
      if (res.ok && data?.success) {
        setConversations((prev) => prev.filter((c) => (c.id || c._id) !== convId));
        if (activeConversationId === convId) {
          setActiveConversationId(null);
          setMessages([]);
        }
      }
    } catch {
      setErrorBanner('Unable to delete conversation. Please try again.');
    }
  };

  const handleClearAllHistory = async () => {
    if (isSending || conversations.length === 0) return;
    if (!window.confirm('Delete all your saved AI Health Assistant conversations?')) return;
    try {
      const res = await fetch(`${API_BASE}/ai/conversations`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.status === 401) {
        onUnauthorized?.();
        return;
      }
      if (res.ok) {
        setConversations([]);
        setActiveConversationId(null);
        setMessages([]);
      }
    } catch {
      setErrorBanner('Unable to clear chat history. Please try again.');
    }
  };

  const handleCopyMessage = async (msgId, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(msgId);
      setTimeout(() => {
        setCopiedId((prev) => (prev === msgId ? '' : prev));
      }, 2000);
    } catch {
      setErrorBanner('Clipboard permission was denied by the browser.');
    }
  };

  const submitPrompt = async (promptText) => {
    const query = String(promptText || '').trim();
    if (!query || isSending) return;

    const optimisticUserId = `temp-user-${Date.now()}`;
    const optimisticUserMsg = {
      id: optimisticUserId,
      role: 'user',
      content: query,
      createdAt: new Date().toISOString()
    };

    setMessages((prev) => [...prev, optimisticUserMsg]);
    setInputMessage('');
    setIsSending(true);
    setErrorBanner(null);
    setFailedPrompt('');

    try {
      const res = await fetch(`${API_BASE}/ai/chat`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          message: query,
          conversationId: activeConversationId || undefined
        })
      });

      if (res.status === 401) {
        onUnauthorized?.();
        return;
      }

      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success && data.conversation) {
        const savedConv = data.conversation;
        const resolvedId = savedConv.id || savedConv._id;
        setActiveConversationId(resolvedId);
        setMessages(Array.isArray(savedConv.messages) ? savedConv.messages : []);
        fetchConversations();
      } else {
        setMessages((prev) => prev.filter((m) => m.id !== optimisticUserId));
        setFailedPrompt(query);
        setErrorBanner(data?.message || `AI service error (${res.status}). Please try again.`);
      }
    } catch {
      setMessages((prev) => prev.filter((m) => m.id !== optimisticUserId));
      setFailedPrompt(query);
      setErrorBanner('Unable to connect to the AI backend server. Please verify your connection and try again.');
    } finally {
      setIsSending(false);
    }
  };

  const handleFormSubmit = (e) => {
    e.preventDefault();
    submitPrompt(inputMessage);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submitPrompt(inputMessage);
    }
  };

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        background: '#121620',
        borderRadius: '16px',
        border: '1px solid rgba(255,255,255,0.08)',
        overflow: 'hidden',
        minHeight: '640px',
        height: 'calc(100vh - 210px)',
        maxHeight: '820px'
      }}
    >
      <style>{`
        @keyframes lifelinkAiPulse {
          0%, 80%, 100% { opacity: 0.25; transform: scale(0.85); }
          40% { opacity: 1; transform: scale(1.1); }
        }
        .ai-typing-dot {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background: #00d2ff;
          display: inline-block;
          animation: lifelinkAiPulse 1.2s infinite ease-in-out;
        }
        .ai-typing-dot:nth-child(2) { animation-delay: 0.2s; }
        .ai-typing-dot:nth-child(3) { animation-delay: 0.4s; }
        .ai-chat-shell {
          display: flex;
          flex: 1;
          min-height: 0;
          position: relative;
        }
        .ai-history-sidebar {
          width: 270px;
          flex-shrink: 0;
          background: #0d111a;
          border-right: 1px solid rgba(255,255,255,0.07);
          display: flex;
          flex-direction: column;
        }
        .ai-mobile-history-btn {
          display: none;
        }
        @media (max-width: 860px) {
          .ai-mobile-history-btn {
            display: inline-flex;
          }
          .ai-history-sidebar {
            position: absolute;
            top: 0;
            bottom: 0;
            left: 0;
            z-index: 20;
            width: 82%;
            max-width: 300px;
            box-shadow: 0 12px 40px rgba(0,0,0,0.75);
            transform: translateX(-105%);
            transition: transform 0.2s ease;
          }
          .ai-history-sidebar.open {
            transform: translateX(0);
          }
        }
      `}</style>

      {/* Top Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.75rem',
          padding: '0.9rem 1.25rem',
          borderBottom: '1px solid rgba(255,255,255,0.07)',
          background: 'rgba(10, 12, 16, 0.75)',
          flexWrap: 'wrap'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <button
            type="button"
            className="btn-secondary ai-mobile-history-btn"
            onClick={() => setShowMobileHistory((v) => !v)}
            style={{ padding: '0.4rem 0.75rem', fontSize: '0.8rem' }}
          >
            ☰ History ({conversations.length})
          </button>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
              <h3 style={{ fontSize: '1.15rem', color: '#fff', margin: 0 }}>🤖 AI Health Assistant</h3>
              {providerStatus && (
                <span
                  style={{
                    fontSize: '0.72rem',
                    padding: '0.15rem 0.55rem',
                    borderRadius: '999px',
                    background: providerStatus.configured ? 'rgba(0, 210, 255, 0.12)' : 'rgba(255, 159, 28, 0.14)',
                    border: `1px solid ${providerStatus.configured ? 'rgba(0, 210, 255, 0.45)' : 'rgba(255, 159, 28, 0.45)'}`,
                    color: providerStatus.configured ? '#00d2ff' : '#ff9f1c'
                  }}
                >
                  {providerStatus.configured
                    ? `${providerStatus.provider.toUpperCase()} • ${providerStatus.model}`
                    : 'Provider Key Required'}
                </span>
              )}
            </div>
            <p style={{ margin: '0.2rem 0 0', fontSize: '0.78rem', color: '#9ca3af' }}>
              Ask about blood donation, health, first aid, nutrition, science, coding, or general topics
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleNewChat}
          disabled={isSending}
          className="btn-secondary"
          style={{
            padding: '0.45rem 0.9rem',
            fontSize: '0.84rem',
            borderColor: 'rgba(0, 210, 255, 0.35)',
            color: '#00d2ff'
          }}
        >
          + New Chat
        </button>
      </div>

      {/* Health Safety Banner */}
      <div
        style={{
          padding: '0.55rem 1.25rem',
          background: 'rgba(255, 62, 62, 0.08)',
          borderBottom: '1px solid rgba(255, 62, 62, 0.2)',
          fontSize: '0.78rem',
          color: '#fca5a5',
          display: 'flex',
          alignItems: 'center',
          gap: '0.5rem'
        }}
      >
        <span>⚕️</span>
        <span>
          Educational information only — not medical diagnosis or prescriptions. Blood donation eligibility requires clinical screening. For emergencies, call 108 / 112 / 911 immediately.
        </span>
      </div>

      <div className="ai-chat-shell">
        {/* Conversation History Sidebar */}
        <aside className={`ai-history-sidebar ${showMobileHistory ? 'open' : ''}`}>
          <div style={{ padding: '0.75rem', borderBottom: '1px solid rgba(255,255,255,0.06)', display: 'flex', gap: '0.5rem' }}>
            <button
              type="button"
              onClick={handleNewChat}
              disabled={isSending}
              className="btn-primary"
              style={{ flex: 1, padding: '0.5rem 0.75rem', fontSize: '0.82rem' }}
            >
              + New Chat
            </button>
            {conversations.length > 0 && (
              <button
                type="button"
                onClick={handleClearAllHistory}
                disabled={isSending}
                title="Delete all chat history"
                className="btn-secondary"
                style={{ padding: '0.5rem 0.65rem', fontSize: '0.78rem', color: '#fca5a5' }}
              >
                Clear
              </button>
            )}
          </div>

          <div style={{ flex: 1, overflowY: 'auto', padding: '0.5rem', display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
            {isLoadingList ? (
              <div style={{ padding: '1rem', fontSize: '0.82rem', color: '#9ca3af', textAlign: 'center' }}>
                Loading saved chats...
              </div>
            ) : conversations.length === 0 ? (
              <div style={{ padding: '1.25rem 0.75rem', fontSize: '0.82rem', color: '#6b7280', textAlign: 'center' }}>
                No saved conversations yet. Start asking questions to save private chat history here.
              </div>
            ) : (
              conversations.map((conv) => {
                const cid = conv.id || conv._id;
                const isActive = cid === activeConversationId;
                return (
                  <div
                    key={cid}
                    onClick={() => handleOpenConversation(cid)}
                    style={{
                      padding: '0.6rem 0.65rem',
                      borderRadius: '10px',
                      cursor: 'pointer',
                      background: isActive ? 'rgba(0, 210, 255, 0.12)' : 'rgba(255,255,255,0.02)',
                      border: `1px solid ${isActive ? 'rgba(0, 210, 255, 0.4)' : 'rgba(255,255,255,0.04)'}`,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '0.45rem'
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div
                        style={{
                          fontSize: '0.84rem',
                          fontWeight: 600,
                          color: isActive ? '#fff' : '#e5e7eb',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis'
                        }}
                      >
                        {conv.title || 'New Conversation'}
                      </div>
                      <div style={{ fontSize: '0.71rem', color: '#9ca3af', marginTop: '0.15rem' }}>
                        {formatRelativeTime(conv.lastMessageAt)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => handleDeleteConversation(e, cid)}
                      title="Delete conversation"
                      aria-label="Delete conversation"
                      style={{
                        background: 'transparent',
                        border: 'none',
                        color: '#9ca3af',
                        fontSize: '0.85rem',
                        padding: '0.2rem 0.35rem',
                        borderRadius: '6px'
                      }}
                    >
                      🗑️
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* Main Chat Area */}
        <div
          onClick={() => showMobileHistory && setShowMobileHistory(false)}
          style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, background: 'rgba(10, 12, 16, 0.4)' }}
        >
          <div style={{ flex: 1, overflowY: 'auto', padding: '1.15rem', display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
            {isLoadingMessages ? (
              <div style={{ margin: 'auto', color: '#9ca3af', fontSize: '0.92rem' }}>
                Loading conversation...
              </div>
            ) : messages.length === 0 ? (
              <div style={{ margin: 'auto', maxWidth: '640px', width: '100%', textAlign: 'center', padding: '1rem 0.5rem' }}>
                <div style={{ fontSize: '2rem', marginBottom: '0.5rem' }}>🤖</div>
                <h4 style={{ fontSize: '1.15rem', color: '#fff', marginBottom: '0.45rem' }}>
                  LifeLink AI Assistant
                </h4>
                <p style={{ fontSize: '0.9rem', color: '#9ca3af', marginBottom: '1.25rem', lineHeight: 1.5 }}>
                  Ask any follow-up question in simple English—from blood donation and wellness to science, coding, and general knowledge.
                </p>

                {providerStatus && !providerStatus.configured && (
                  <div
                    style={{
                      marginBottom: '1rem',
                      padding: '0.8rem 1rem',
                      borderRadius: '10px',
                      background: 'rgba(255, 159, 28, 0.1)',
                      border: '1px solid rgba(255, 159, 28, 0.35)',
                      color: '#fcd34d',
                      fontSize: '0.84rem',
                      textAlign: 'left'
                    }}
                  >
                    <strong>Backend AI Setup Needed:</strong> Add <code>GEMINI_API_KEY</code> (or <code>OPENAI_API_KEY</code> / <code>GROQ_API_KEY</code>) to <code>backend/.env</code> and restart the backend server to enable live LLM responses.
                  </div>
                )}

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '0.65rem', textAlign: 'left' }}>
                  {STARTER_PROMPTS.map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      disabled={isSending}
                      onClick={() => submitPrompt(item.prompt)}
                      style={{
                        background: '#161c2d',
                        border: '1px solid rgba(255,255,255,0.08)',
                        borderRadius: '10px',
                        padding: '0.75rem',
                        color: '#e5e7eb',
                        textAlign: 'left'
                      }}
                    >
                      <div style={{ fontSize: '0.75rem', color: '#00d2ff', fontWeight: 700, marginBottom: '0.25rem' }}>
                        {item.label}
                      </div>
                      <div style={{ fontSize: '0.82rem', color: '#d1d5db', lineHeight: 1.35 }}>
                        {item.prompt}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg, idx) => {
                const isUser = msg.role === 'user';
                const msgKey = msg.id || msg._id || `msg-${idx}`;
                return (
                  <div
                    key={msgKey}
                    style={{
                      alignSelf: isUser ? 'flex-end' : 'flex-start',
                      maxWidth: '85%',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: isUser ? 'flex-end' : 'flex-start',
                      gap: '0.3rem'
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.5rem',
                        fontSize: '0.73rem',
                        color: '#9ca3af',
                        padding: '0 0.25rem'
                      }}
                    >
                      <span style={{ fontWeight: 600, color: isUser ? '#00d2ff' : '#fca5a5' }}>
                        {isUser ? 'You' : 'LifeLink AI'}
                      </span>
                      {msg.createdAt && <span>• {formatRelativeTime(msg.createdAt)}</span>}
                      {!isUser && (
                        <button
                          type="button"
                          onClick={() => handleCopyMessage(msgKey, msg.content)}
                          style={{
                            background: 'rgba(255,255,255,0.06)',
                            border: '1px solid rgba(255,255,255,0.1)',
                            color: copiedId === msgKey ? '#10b981' : '#d1d5db',
                            fontSize: '0.7rem',
                            padding: '0.12rem 0.45rem',
                            borderRadius: '6px',
                            marginLeft: '0.25rem'
                          }}
                        >
                          {copiedId === msgKey ? 'Copied ✓' : 'Copy'}
                        </button>
                      )}
                    </div>

                    <div
                      style={{
                        background: isUser ? 'rgba(0, 210, 255, 0.14)' : '#171e2e',
                        border: isUser
                          ? '1px solid rgba(0, 210, 255, 0.45)'
                          : msg.safetyNotice
                            ? '1px solid rgba(255, 62, 62, 0.55)'
                            : '1px solid rgba(255,255,255,0.08)',
                        padding: '0.85rem 1.05rem',
                        borderRadius: isUser ? '14px 14px 4px 14px' : '14px 14px 14px 4px',
                        color: '#f3f4f6',
                        fontSize: '0.94rem',
                        wordBreak: 'break-word'
                      }}
                    >
                      {isUser ? (
                        <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>{msg.content}</div>
                      ) : (
                        <FormattedAiText text={msg.content} />
                      )}
                    </div>
                  </div>
                );
              })
            )}

            {isSending && (
              <div
                style={{
                  alignSelf: 'flex-start',
                  background: '#171e2e',
                  border: '1px solid rgba(0, 210, 255, 0.25)',
                  borderRadius: '14px 14px 14px 4px',
                  padding: '0.75rem 1rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.55rem',
                  color: '#9ca3af',
                  fontSize: '0.86rem'
                }}
              >
                <span className="ai-typing-dot" />
                <span className="ai-typing-dot" />
                <span className="ai-typing-dot" />
                <span>Thinking...</span>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {errorBanner && (
            <div
              style={{
                margin: '0 1rem 0.65rem',
                padding: '0.65rem 0.9rem',
                borderRadius: '10px',
                background: 'rgba(255, 62, 62, 0.12)',
                border: '1px solid rgba(255, 62, 62, 0.4)',
                color: '#fecaca',
                fontSize: '0.84rem',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.75rem',
                flexWrap: 'wrap'
              }}
            >
              <span>⚠️ {errorBanner}</span>
              {failedPrompt && !isSending && (
                <button
                  type="button"
                  onClick={() => submitPrompt(failedPrompt)}
                  className="btn-secondary"
                  style={{ padding: '0.3rem 0.7rem', fontSize: '0.78rem', color: '#fff' }}
                >
                  Retry
                </button>
              )}
            </div>
          )}

          {/* Input Composer */}
          <form
            onSubmit={handleFormSubmit}
            style={{
              padding: '0.85rem 1rem',
              borderTop: '1px solid rgba(255,255,255,0.07)',
              background: '#0d111a',
              display: 'flex',
              alignItems: 'flex-end',
              gap: '0.65rem'
            }}
          >
            <textarea
              rows={2}
              value={inputMessage}
              onChange={(e) => setInputMessage(e.target.value)}
              onKeyDown={handleKeyDown}
              disabled={isSending}
              maxLength={4000}
              placeholder="Ask a question or follow up... (Enter to send, Shift+Enter for new line)"
              style={{
                flex: 1,
                resize: 'none',
                background: '#0a0c10',
                border: '1px solid rgba(255,255,255,0.12)',
                borderRadius: '10px',
                color: '#fff',
                padding: '0.7rem 0.95rem',
                fontFamily: 'inherit',
                fontSize: '0.94rem',
                lineHeight: 1.4,
                outline: 'none'
              }}
            />
            <button
              type="submit"
              disabled={isSending || !inputMessage.trim()}
              className="btn-primary"
              style={{
                padding: '0.75rem 1.35rem',
                opacity: isSending || !inputMessage.trim() ? 0.55 : 1,
                whiteSpace: 'nowrap'
              }}
            >
              {isSending ? 'Sending...' : 'Send'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
