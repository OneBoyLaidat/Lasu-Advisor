'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/browser';
import type { ChatMessage, ChatThread, Profile } from '@/lib/types';
import { Icon } from './icons';

function getInitials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

function formatMessageTime(iso: string) {
  const date = new Date(iso);
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatDateSeparator(iso: string) {
  const date = new Date(iso);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);

  if (date.toDateString() === today.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() !== today.getFullYear() ? 'numeric' : undefined,
  });
}

function formatShortRelative(iso: string) {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'now';
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  return `${days}d`;
}

export function MessagesView({
  currentUserId,
  profile,
  initialActiveChats,
  initialArchivedChats,
  initialChatWith = null,
  initialEnsuredChatId = null,
  initialDeepLinkError = null,
}: {
  currentUserId: string;
  profile: Profile;
  initialActiveChats: ChatThread[];
  initialArchivedChats: ChatThread[];
  initialChatWith?: string | null;
  initialEnsuredChatId?: string | null;
  initialDeepLinkError?: string | null;
}) {
  const searchParams = useSearchParams();
  const activeChatWith =
    searchParams.get('chatWith')?.trim() || initialChatWith || null;

  const isAllowedStudentPartner = useCallback(
    (partnerUserId: string) => {
      if (partnerUserId === currentUserId) return false;
      if (profile.role !== 'student') return true;
      return Boolean(
        profile.assigned_advisor?.id &&
          profile.assigned_advisor.id === partnerUserId
      );
    },
    [currentUserId, profile.role, profile.assigned_advisor?.id]
  );

  const sanitizedInitialActive = useMemo(
    () =>
      initialActiveChats.filter((c) => isAllowedStudentPartner(c.partner.user_id)),
    [initialActiveChats, isAllowedStudentPartner]
  );

  const sanitizedInitialArchived = useMemo(
    () =>
      profile.role === 'student'
        ? []
        : initialArchivedChats.filter((c) => c.partner.user_id !== currentUserId),
    [initialArchivedChats, profile.role, currentUserId]
  );

  const deepLinkedActive = activeChatWith
    ? sanitizedInitialActive.find(
        (c) =>
          c.partner.user_id === activeChatWith ||
          (initialEnsuredChatId ? c.id === initialEnsuredChatId : false)
      ) ?? null
    : null;
  const deepLinkedArchived =
    activeChatWith && !deepLinkedActive
      ? sanitizedInitialArchived.find((c) => c.partner.user_id === activeChatWith) ?? null
      : null;

  const [activeChats, setActiveChats] = useState<ChatThread[]>(sanitizedInitialActive);
  const [archivedChats, setArchivedChats] = useState<ChatThread[]>(
    sanitizedInitialArchived
  );
  const [tab, setTab] = useState<'active' | 'archived'>(
    deepLinkedArchived ? 'archived' : 'active'
  );
  const [search, setSearch] = useState('');
  const [selectedChatId, setSelectedChatId] = useState<string | null>(
    deepLinkedActive?.id ??
      initialEnsuredChatId ??
      deepLinkedArchived?.id ??
      sanitizedInitialActive[0]?.id ??
      sanitizedInitialArchived[0]?.id ??
      null
  );
  const [mobileShowThread, setMobileShowThread] = useState(
    Boolean(
      deepLinkedActive ||
        deepLinkedArchived ||
        initialEnsuredChatId ||
        initialDeepLinkError
    ) || (sanitizedInitialActive.length === 1 && profile.role === 'student')
  );
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [resolvingDeepLink, setResolvingDeepLink] = useState(false);
  const [deepLinkError, setDeepLinkError] = useState<string | null>(
    initialDeepLinkError
  );
  const [errorText, setErrorText] = useState<string | null>(null);
  const [partnerTyping, setPartnerTyping] = useState(false);
  const [showProfileDrawer, setShowProfileDrawer] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const composerInputRef = useRef<HTMLInputElement | null>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastHandledDeepLinkRef = useRef<string | null>(null);
  const supabase = useMemo(() => createClient(), []);

  const allChats = useMemo(
    () => [...activeChats, ...archivedChats],
    [activeChats, archivedChats]
  );

  const selectedChat = useMemo(
    () => allChats.find((c) => c.id === selectedChatId) ?? null,
    [allChats, selectedChatId]
  );

  const visibleList = useMemo(() => {
    const source = tab === 'active' ? activeChats : archivedChats;
    const q = search.trim().toLowerCase();
    if (!q) return source;
    return source.filter(
      (c) =>
        c.partner.name.toLowerCase().includes(q) ||
        (c.partner.department ?? '').toLowerCase().includes(q) ||
        c.partner.role_label.toLowerCase().includes(q)
    );
  }, [tab, activeChats, archivedChats, search]);

  const refreshThreads = useCallback(
    async (chatWithParam?: string | null) => {
      try {
        const targetParam = chatWithParam ?? activeChatWith;
        const url = targetParam
          ? `/api/portal/chats?chatWith=${encodeURIComponent(targetParam)}`
          : '/api/portal/chats';
        const res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) return null;
        const data = (await res.json()) as {
          activeChats?: ChatThread[];
          archivedChats?: ChatThread[];
          ensuredChatId?: string | null;
          deepLinkError?: string | null;
        };
        if (data.activeChats) {
          setActiveChats(
            data.activeChats.filter((c) => isAllowedStudentPartner(c.partner.user_id))
          );
        }
        if (data.archivedChats) {
          setArchivedChats(
            profile.role === 'student'
              ? []
              : data.archivedChats.filter((c) => c.partner.user_id !== currentUserId)
          );
        }
        return data;
      } catch {
        return null;
      }
    },
    [activeChatWith, currentUserId, isAllowedStudentPartner, profile.role]
  );

  // Resolve ?chatWith=<userId> whenever URL search param changes or navigates client-side
  useEffect(() => {
    if (!activeChatWith) {
      lastHandledDeepLinkRef.current = null;
      setDeepLinkError(null);
      return;
    }

    if (activeChatWith === currentUserId) {
      lastHandledDeepLinkRef.current = activeChatWith;
      setDeepLinkError('You cannot send a message to yourself.');
      setMobileShowThread(true);
      return;
    }

    const activeMatch = activeChats.find(
      (c) => c.partner.user_id === activeChatWith
    );
    if (activeMatch) {
      setTab('active');
      setSelectedChatId(activeMatch.id);
      setMobileShowThread(true);
      setDeepLinkError(null);
      if (lastHandledDeepLinkRef.current !== activeChatWith) {
        lastHandledDeepLinkRef.current = activeChatWith;
        setTimeout(() => composerInputRef.current?.focus(), 60);
      }
      return;
    }

    const archivedMatch = archivedChats.find(
      (c) => c.partner.user_id === activeChatWith
    );
    if (archivedMatch && lastHandledDeepLinkRef.current === activeChatWith) {
      setTab('archived');
      setSelectedChatId(archivedMatch.id);
      setMobileShowThread(true);
      return;
    }

    if (lastHandledDeepLinkRef.current === activeChatWith) {
      return;
    }

    let cancelled = false;
    lastHandledDeepLinkRef.current = activeChatWith;
    setResolvingDeepLink(true);
    setDeepLinkError(null);
    setMobileShowThread(true);

    refreshThreads(activeChatWith)
      .then((data) => {
        if (cancelled || !data) return;
        const nextActive = data.activeChats ?? [];
        const nextArchived = data.archivedChats ?? [];
        const resolvedActive =
          (data.ensuredChatId
            ? nextActive.find((c) => c.id === data.ensuredChatId)
            : null) ??
          nextActive.find((c) => c.partner.user_id === activeChatWith) ??
          null;

        if (resolvedActive) {
          setTab('active');
          setSelectedChatId(resolvedActive.id);
          setMobileShowThread(true);
          setDeepLinkError(null);
          setTimeout(() => composerInputRef.current?.focus(), 60);
          return;
        }

        const resolvedArchived =
          nextArchived.find((c) => c.partner.user_id === activeChatWith) ?? null;
        if (resolvedArchived) {
          setTab('archived');
          setSelectedChatId(resolvedArchived.id);
          setMobileShowThread(true);
          setDeepLinkError(null);
          return;
        }

        setDeepLinkError(
          data.deepLinkError ||
            'Direct conversation could not be opened because this recipient is outside your departmental advising scope.'
        );
      })
      .finally(() => {
        if (!cancelled) setResolvingDeepLink(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeChatWith, activeChats, archivedChats, currentUserId, refreshThreads]);

  const markChatRead = useCallback(async (chatId: string) => {
    try {
      const res = await fetch('/api/portal/chats', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chatId }),
      });
      if (!res.ok) return;
      const { read_at } = (await res.json()) as { read_at: string };
      setActiveChats((prev) =>
        prev.map((c) =>
          c.id !== chatId
            ? c
            : {
                ...c,
                unread_count: 0,
                messages: c.messages.map((m) =>
                  !m.is_mine && !m.read_at ? { ...m, read_at } : m
                ),
              }
        )
      );
    } catch {
      // Ignore transient errors
    }
  }, []);

  // Scroll to bottom when switching or receiving messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [selectedChat?.id, selectedChat?.messages.length, partnerTyping]);

  // Mark incoming unread messages as read when opening an active chat
  useEffect(() => {
    if (selectedChat && selectedChat.status === 'active' && selectedChat.unread_count > 0) {
      markChatRead(selectedChat.id);
    }
  }, [selectedChat, markChatRead]);

  // Real-time Postgres changes + typing broadcast channel for active chat
  useEffect(() => {
    const dbChannel = supabase
      .channel('portal-messages-sync')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'messages' },
        () => {
          refreshThreads();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'chats' },
        () => {
          refreshThreads();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(dbChannel);
    };
  }, [supabase, refreshThreads]);

  useEffect(() => {
    if (!selectedChat || selectedChat.status !== 'active') {
      setPartnerTyping(false);
      return;
    }

    const typingChannel = supabase.channel(`typing:${selectedChat.id}`, {
      config: { broadcast: { self: false } },
    });

    typingChannel
      .on('broadcast', { event: 'typing' }, (payload) => {
        const sender = payload.payload?.senderName;
        if (sender && sender !== profile.full_name) {
          setPartnerTyping(true);
          if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
          typingTimeoutRef.current = setTimeout(() => setPartnerTyping(false), 2600);
        }
      })
      .subscribe();

    return () => {
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      supabase.removeChannel(typingChannel);
    };
  }, [supabase, selectedChat, profile.full_name]);

  function broadcastTyping() {
    if (!selectedChat || selectedChat.status !== 'active') return;
    supabase.channel(`typing:${selectedChat.id}`).send({
      type: 'broadcast',
      event: 'typing',
      payload: { senderName: profile.full_name },
    });
  }

  async function sendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedChat || selectedChat.status !== 'active' || sending) return;
    if (selectedChat.partner.user_id === currentUserId) {
      setErrorText('You cannot send a message to yourself.');
      return;
    }
    if (!isAllowedStudentPartner(selectedChat.partner.user_id)) {
      setErrorText(
        'Students may only message their currently assigned direct level advisor.'
      );
      return;
    }
    const text = draft.trim();
    if (!text) return;

    setErrorText(null);
    setSending(true);
    try {
      const res = await fetch('/api/portal/chats', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chatId: selectedChat.id,
          recipientId: selectedChat.partner.user_id,
          body: text,
        }),
      });
      const payload = (await res.json()) as {
        error?: string;
        message?: ChatMessage;
      };
      if (!res.ok || !payload.message) {
        setErrorText(payload.error || 'Unable to send message.');
        return;
      }

      const newMsg = payload.message;
      setDraft('');
      setActiveChats((prev) =>
        prev.map((c) =>
          c.id !== selectedChat.id
            ? c
            : {
                ...c,
                updated_at: newMsg.created_at,
                last_message: {
                  body: newMsg.body,
                  created_at: newMsg.created_at,
                  is_mine: true,
                },
                messages: c.messages.some((m) => m.id === newMsg.id)
                  ? c.messages
                  : [...c.messages, newMsg],
              }
        )
      );
    } finally {
      setSending(false);
    }
  }

  function openThread(chat: ChatThread) {
    setSelectedChatId(chat.id);
    setMobileShowThread(true);
    setShowProfileDrawer(false);
    setErrorText(null);
    setDeepLinkError(null);
  }

  return (
    <main className="page dm-page">
      <div
        className={`dm-shell card ${mobileShowThread ? 'is-thread-open' : ''}`}
        aria-label="Direct messages"
      >
        {/* Left pane: Conversation List (Active + Archived) */}
        <aside className="dm-sidebar">
          <div className="dm-sidebar-top">
            <div className="dm-sidebar-title-row">
              <h1 className="dm-heading">Messages</h1>
              <span className="badge-chip">{activeChats.length} active</span>
            </div>

            {profile.role !== 'student' ? (
              <div className="dm-tabs" role="tablist" aria-label="Conversation status">
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'active'}
                  className={tab === 'active' ? 'active' : ''}
                  onClick={() => setTab('active')}
                >
                  <Icon name="message" size={14} />
                  <span>Active ({activeChats.length})</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'archived'}
                  className={tab === 'archived' ? 'active' : ''}
                  onClick={() => setTab('archived')}
                >
                  <Icon name="archive" size={14} />
                  <span>Archived ({archivedChats.length})</span>
                </button>
              </div>
            ) : null}

            <div className="dm-search-wrap">
              <span className="dm-search-icon">
                <Icon name="search" size={15} />
              </span>
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  tab === 'active' ? 'Search active chats…' : 'Search archived chats…'
                }
                aria-label="Search conversations"
              />
            </div>
          </div>

          <div className="dm-thread-list" role="list">
            {resolvingDeepLink && visibleList.length === 0 ? (
              <div aria-label="Loading conversation list">
                {[0, 1, 2].map((idx) => (
                  <div key={idx} className="dm-skeleton-item">
                    <div className="skeleton-circle" style={{ width: 42, height: 42 }} />
                    <div style={{ flex: 1, display: 'grid', gap: 6 }}>
                      <div className="skeleton-bar" style={{ width: '58%', height: 14 }} />
                      <div className="skeleton-bar" style={{ width: '82%', height: 12 }} />
                    </div>
                  </div>
                ))}
              </div>
            ) : visibleList.length === 0 ? (
              <div className="dm-empty-list">
                <Icon name={tab === 'active' ? 'message' : 'archive'} size={22} />
                <p>
                  {tab === 'active'
                    ? profile.role === 'student'
                      ? 'Your level advisor has not been assigned to this cohort yet.'
                      : 'No active conversations in your advising scope yet.'
                    : 'No archived conversations yet. Past chats move here automatically when an advisor changes.'}
                </p>
              </div>
            ) : (
              visibleList.map((chat) => {
                const isSelected = chat.id === selectedChat?.id;
                return (
                  <button
                    key={chat.id}
                    type="button"
                    role="listitem"
                    className={`dm-thread-item ${isSelected ? 'is-selected' : ''}`}
                    onClick={() => openThread(chat)}
                  >
                    <div className="dm-avatar-ring">
                      <div className="dm-avatar">
                        {getInitials(chat.partner.name) || 'LA'}
                      </div>
                      {chat.status === 'active' ? (
                        <span className="dm-presence-dot" aria-hidden="true" />
                      ) : null}
                    </div>

                    <div className="dm-thread-meta">
                      <div className="dm-thread-row">
                        <strong className="dm-thread-name">{chat.partner.name}</strong>
                        <span className="dm-thread-time">
                          {formatShortRelative(chat.updated_at)}
                        </span>
                      </div>

                      <div className="dm-thread-row">
                        <span className="dm-thread-preview">
                          {chat.last_message
                            ? `${chat.last_message.is_mine ? 'You: ' : ''}${chat.last_message.body}`
                            : `${chat.partner.role_label}${chat.partner.department ? ` · ${chat.partner.department}` : ''}`}
                        </span>
                        {chat.unread_count > 0 ? (
                          <span className="dm-unread-pill">{chat.unread_count}</span>
                        ) : chat.status === 'archived' ? (
                          <span className="dm-archived-tag">Archived</span>
                        ) : null}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right pane: Direct Message Thread */}
        <section className="dm-thread-pane" aria-label="Active conversation">
          {resolvingDeepLink &&
          (!selectedChat ||
            (activeChatWith && selectedChat.partner.user_id !== activeChatWith)) ? (
            <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
              <div className="dm-skeleton-thread-header">
                <div className="skeleton-circle" style={{ width: 42, height: 42 }} />
                <div style={{ flex: 1, display: 'grid', gap: 6 }}>
                  <div className="skeleton-bar" style={{ width: 180, height: 16 }} />
                  <div className="skeleton-bar" style={{ width: 240, height: 12 }} />
                </div>
              </div>
              <div style={{ padding: 24, display: 'grid', gap: 16 }}>
                <div className="skeleton-bar" style={{ width: '56%', height: 48 }} />
                <div
                  className="skeleton-bar"
                  style={{ width: '48%', height: 44, justifySelf: 'end' }}
                />
                <div className="skeleton-bar" style={{ width: '62%', height: 48 }} />
              </div>
            </div>
          ) : deepLinkError &&
            (!selectedChat ||
              (activeChatWith && selectedChat.partner.user_id !== activeChatWith)) ? (
            <div className="dm-empty-thread">
              <div className="notice error" role="alert" style={{ maxWidth: 460 }}>
                <Icon name="alert" size={16} />
                <span>{deepLinkError}</span>
              </div>
              {activeChats[0] ? (
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => openThread(activeChats[0])}
                >
                  <span>Return to {activeChats[0].partner.name}</span>
                </button>
              ) : null}
            </div>
          ) : !selectedChat ? (
            <div className="dm-empty-thread">
              <div className="dm-empty-icon">
                <Icon name="message" size={28} />
              </div>
              <h2>Select a conversation</h2>
              <p>
                {profile.role === 'student'
                  ? 'Your direct thread with your assigned level advisor appears here.'
                  : 'Choose a student or colleague from your inbox to begin messaging.'}
              </p>
            </div>
          ) : (
            <>
              <header className="dm-thread-header">
                <div className="dm-header-left">
                  <button
                    type="button"
                    className="icon-button dm-back-btn"
                    onClick={() => setMobileShowThread(false)}
                    aria-label="Back to conversations"
                  >
                    <Icon name="chevronLeft" size={18} />
                  </button>

                  <div className="dm-avatar-ring">
                    <div className="dm-avatar">
                      {getInitials(selectedChat.partner.name) || 'LA'}
                    </div>
                    {selectedChat.status === 'active' ? (
                      <span className="dm-presence-dot" aria-hidden="true" />
                    ) : null}
                  </div>

                  <div className="dm-header-identity">
                    <div className="dm-header-name-row">
                      <h2>{selectedChat.partner.name}</h2>
                      <span className="badge-chip">
                        {selectedChat.partner.role_label}
                      </span>
                      {selectedChat.status === 'archived' ? (
                        <span className="dm-archived-tag">Read-only</span>
                      ) : null}
                    </div>
                    <p className="dm-header-sub">
                      {[
                        selectedChat.partner.department,
                        selectedChat.partner.level,
                      ]
                        .filter(Boolean)
                        .join(' · ') || 'Lagos State University'}
                    </p>
                  </div>
                </div>

                <div className="dm-header-actions">
                  {profile.role !== 'student' &&
                  selectedChat.partner.role === 'student' &&
                  selectedChat.status === 'active' ? (
                    <Link
                      href={`/dashboard?scheduleWith=${encodeURIComponent(
                        selectedChat.partner.user_id
                      )}#meetings`}
                      className="secondary-button dm-schedule-link"
                    >
                      <Icon name="calendar" size={15} />
                      <span>Schedule meeting</span>
                    </Link>
                  ) : null}

                  <button
                    type="button"
                    className="ghost-button"
                    onClick={() => setShowProfileDrawer((prev) => !prev)}
                    aria-expanded={showProfileDrawer}
                  >
                    <Icon name="user" size={16} />
                    <span>Details</span>
                  </button>
                </div>
              </header>

              {showProfileDrawer ? (
                <div className="dm-partner-card">
                  <div className="dm-partner-grid">
                    <div>
                      <span>Name</span>
                      <strong>{selectedChat.partner.name}</strong>
                    </div>
                    <div>
                      <span>Role</span>
                      <strong>{selectedChat.partner.role_label}</strong>
                    </div>
                    <div>
                      <span>Department</span>
                      <strong>{selectedChat.partner.department || 'Faculty-wide'}</strong>
                    </div>
                    <div>
                      <span>Faculty</span>
                      <strong>{selectedChat.partner.faculty || 'LASU Central'}</strong>
                    </div>
                    {selectedChat.partner.level ? (
                      <div>
                        <span>Level</span>
                        <strong>{selectedChat.partner.level}</strong>
                      </div>
                    ) : null}
                  </div>
                </div>
              ) : null}

              {selectedChat.status === 'archived' ? (
                <div className="dm-archived-banner" role="status">
                  <Icon name="archive" size={16} />
                  <span>
                    This chat is archived (read-only)
                    {selectedChat.archived_reason
                      ? ` · ${selectedChat.archived_reason}`
                      : ''}
                    {selectedChat.archived_at
                      ? ` on ${new Date(selectedChat.archived_at).toLocaleDateString()}`
                      : ''}
                    .
                  </span>
                </div>
              ) : null}

              <div className="dm-messages-scroll">
                {selectedChat.messages.length === 0 ? (
                  <div className="dm-zero-messages">
                    <div className="dm-avatar dm-avatar-lg">
                      {getInitials(selectedChat.partner.name) || 'LA'}
                    </div>
                    <strong>{selectedChat.partner.name}</strong>
                    <span>
                      {selectedChat.partner.role_label}
                      {selectedChat.partner.department
                        ? ` · ${selectedChat.partner.department}`
                        : ''}
                    </span>
                    <p>
                      {selectedChat.status === 'active'
                        ? 'Send a message to start your direct academic advising conversation.'
                        : 'No messages were exchanged in this archived thread.'}
                    </p>
                  </div>
                ) : (
                  selectedChat.messages.map((msg, idx) => {
                    const prev = idx > 0 ? selectedChat.messages[idx - 1] : null;
                    const showDate =
                      !prev ||
                      new Date(prev.created_at).toDateString() !==
                        new Date(msg.created_at).toDateString();

                    return (
                      <div key={msg.id}>
                        {showDate ? (
                          <div className="dm-date-divider">
                            <span>{formatDateSeparator(msg.created_at)}</span>
                          </div>
                        ) : null}

                        <div
                          className={`dm-bubble-row ${msg.is_mine ? 'is-mine' : 'is-theirs'}`}
                        >
                          {!msg.is_mine ? (
                            <div className="dm-bubble-avatar" aria-hidden="true">
                              {getInitials(selectedChat.partner.name) || 'A'}
                            </div>
                          ) : null}

                          <div className="dm-bubble-stack">
                            <div
                              className={`dm-bubble ${msg.is_mine ? 'is-mine' : 'is-theirs'}`}
                            >
                              {msg.body}
                            </div>
                            <div className="dm-bubble-meta">
                              <time dateTime={msg.created_at}>
                                {formatMessageTime(msg.created_at)}
                              </time>
                              {msg.is_mine ? (
                                <span
                                  className={`dm-receipt ${msg.read_at ? 'is-seen' : ''}`}
                                  title={
                                    msg.read_at
                                      ? `Seen ${formatMessageTime(msg.read_at)}`
                                      : 'Delivered'
                                  }
                                >
                                  <Icon
                                    name={msg.read_at ? 'checkCheck' : 'check'}
                                    size={13}
                                  />
                                  <span>{msg.read_at ? 'Seen' : 'Sent'}</span>
                                </span>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}

                {partnerTyping ? (
                  <div className="dm-bubble-row is-theirs">
                    <div className="dm-bubble-avatar" aria-hidden="true">
                      {getInitials(selectedChat.partner.name) || 'A'}
                    </div>
                    <div className="dm-bubble is-theirs dm-typing-bubble" aria-label="Typing">
                      <span className="dm-typing-dot" />
                      <span className="dm-typing-dot" />
                      <span className="dm-typing-dot" />
                    </div>
                  </div>
                ) : null}

                <div ref={messagesEndRef} />
              </div>

              {errorText ? (
                <div className="notice error" style={{ margin: '0 16px 10px' }} role="alert">
                  <Icon name="alert" size={16} />
                  <span>{errorText}</span>
                </div>
              ) : null}

              {selectedChat.status === 'active' ? (
                <form className="dm-composer" onSubmit={sendMessage}>
                  <input
                    ref={composerInputRef}
                    type="text"
                    value={draft}
                    maxLength={10000}
                    onChange={(e) => {
                      setDraft(e.target.value);
                      broadcastTyping();
                    }}
                    placeholder={`Message ${selectedChat.partner.name}…`}
                    aria-label="Message input"
                  />
                  <button
                    type="submit"
                    className="dm-send-btn"
                    disabled={sending || !draft.trim()}
                    aria-label="Send message"
                  >
                    <Icon name="send" size={17} />
                  </button>
                </form>
              ) : null}
            </>
          )}
        </section>
      </div>
    </main>
  );
}
