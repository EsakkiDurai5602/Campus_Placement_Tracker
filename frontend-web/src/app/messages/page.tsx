'use client';

import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { MessageSquare, Search, Send } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest, ApiClientError } from '@/lib/api/client';
import { useAuth } from '@/features/auth/AuthContext';
import { RoleGuard } from '@/components/RoleGuard';
import { useFeedback } from '@/components/ui/Feedback';
import {
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  SkeletonCard,
  StatusPill
} from '@/components/ui/primitives';
import type { ChatConversation, ChatMessage } from '@/types/api';

function MessagesContent() {
  const { user, idToken } = useAuth();
  const searchParams = useSearchParams();
  const initialAppId = searchParams.get('applicationId');
  const queryClient = useQueryClient();
  const { showFeedback } = useFeedback();

  const [selectedAppId, setSelectedAppId] = useState<string | null>(initialAppId);
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const conversationsQuery = useQuery({
    queryKey: ['chat', 'conversations'],
    enabled: Boolean(idToken),
    queryFn: () => apiRequest<ChatConversation[]>('/chat/conversations', { token: idToken })
  });

  const conversations = useMemo(() => {
    const raw = conversationsQuery.data?.data ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return raw;
    return raw.filter(
      (c) =>
        c.companyName.toLowerCase().includes(q) ||
        c.roleTitle.toLowerCase().includes(q) ||
        c.studentName.toLowerCase().includes(q) ||
        c.studentEmail.toLowerCase().includes(q)
    );
  }, [conversationsQuery.data?.data, search]);

  const activeAppId =
    selectedAppId ?? initialAppId ?? conversations[0]?.applicationId ?? null;

  const activeThread = useMemo(
    () => (conversationsQuery.data?.data ?? []).find((c) => c.applicationId === activeAppId) ?? null,
    [conversationsQuery.data?.data, activeAppId]
  );

  const messagesQuery = useQuery({
    queryKey: ['chat', 'messages', activeAppId],
    enabled: Boolean(idToken && activeAppId),
    refetchInterval: 10_000,
    queryFn: () =>
      apiRequest<ChatMessage[]>(`/applications/${activeAppId}/messages`, { token: idToken })
  });

  const messages = messagesQuery.data?.data ?? [];

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, activeAppId]);

  const sendMutation = useMutation({
    mutationFn: (body: string) =>
      apiRequest<ChatMessage>(`/applications/${activeAppId}/messages`, {
        method: 'POST',
        token: idToken,
        body: { body }
      }),
    onSuccess: () => {
      setDraft('');
      setError(null);
      void queryClient.invalidateQueries({ queryKey: ['chat'] });
    },
    onError: (err) => {
      const msg = err instanceof ApiClientError ? err.message : 'Unable to send message.';
      setError(msg);
      showFeedback({ type: 'error', message: msg });
    }
  });

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || !activeAppId) return;
    sendMutation.mutate(trimmed);
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
          <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
          Recruiter ↔ Candidate Messaging
        </div>
        <h1 className="mt-1.5 text-2xl font-bold text-slate-900">Messages</h1>
        <p className="text-sm text-slate-600">
          {user?.role === 'RECRUITER'
            ? 'Direct chat with students who applied to your assigned placement drives.'
            : 'Direct chat with assigned recruiters for drives you have applied to.'}
        </p>
      </div>

      {error && <ErrorBanner message={error} />}

      {conversationsQuery.isLoading ? (
        <SkeletonCard />
      ) : !(conversationsQuery.data?.data ?? []).length ? (
        <EmptyState
          title="No chat threads available yet"
          description={
            user?.role === 'RECRUITER'
              ? 'Students who apply to your assigned placement drives will appear here.'
              : 'Apply to a placement drive first to chat with its assigned recruiter.'
          }
        />
      ) : (
        <div className="grid gap-5 lg:grid-cols-3">
          <Card className="flex flex-col gap-3 lg:col-span-1">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400"
                aria-hidden="true"
              />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search student or drive..."
                className="w-full rounded-xl border border-slate-300 py-2 pl-9 pr-3 text-xs focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div className="max-h-[520px] space-y-1.5 overflow-y-auto pr-1">
              {conversations.map((conv) => {
                const isSelected = conv.applicationId === activeAppId;
                return (
                  <button
                    key={conv.applicationId}
                    type="button"
                    onClick={() => {
                      setSelectedAppId(conv.applicationId);
                      setError(null);
                    }}
                    className={`w-full rounded-xl border p-3 text-left transition ${
                      isSelected
                        ? 'border-indigo-300 bg-indigo-50/70'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-semibold text-slate-900">
                        {user?.role === 'RECRUITER' ? conv.studentName : conv.companyName}
                      </p>
                      <StatusPill status={conv.applicationStatus} />
                    </div>
                    <p className="mt-0.5 text-xs font-medium text-indigo-700">
                      {user?.role === 'RECRUITER'
                        ? `${conv.companyName} — ${conv.roleTitle}`
                        : conv.roleTitle}
                    </p>
                    <p className="mt-1 truncate text-xs text-slate-500">
                      {conv.lastMessage
                        ? `${conv.lastMessage.senderName}: ${conv.lastMessage.body}`
                        : 'No messages yet — start conversation'}
                    </p>
                  </button>
                );
              })}
            </div>
          </Card>

          <Card className="flex min-h-[520px] flex-col justify-between lg:col-span-2">
            {!activeThread ? (
              <EmptyState
                title="Select a conversation"
                description="Choose a student or drive thread on the left."
              />
            ) : (
              <>
                <div className="border-b border-slate-200 pb-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-bold text-slate-900">
                        {user?.role === 'RECRUITER'
                          ? `${activeThread.studentName} (${activeThread.studentEmail})`
                          : `${activeThread.companyName} — ${activeThread.roleTitle}`}
                      </h2>
                      <p className="text-xs text-slate-500">
                        {user?.role === 'RECRUITER'
                          ? `${activeThread.companyName} • ${activeThread.roleTitle}`
                          : 'Assigned Drive Recruiters'}
                      </p>
                    </div>
                    <StatusPill status={activeThread.applicationStatus} />
                  </div>
                </div>

                <div className="my-4 flex-1 space-y-3 overflow-y-auto rounded-xl bg-slate-50 p-4 max-h-[380px]">
                  {messagesQuery.isLoading ? (
                    <p className="text-xs text-slate-500">Loading messages...</p>
                  ) : messages.length === 0 ? (
                    <p className="text-center text-xs text-slate-500 py-10">
                      No messages yet. Say hello to start the conversation.
                    </p>
                  ) : (
                    messages.map((msg) => {
                      const mine = msg.senderUserId === user?.userId;
                      return (
                        <div
                          key={msg.messageId}
                          className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}
                        >
                          <span className="mb-1 text-[11px] font-medium text-slate-500">
                            {mine ? 'You' : `${msg.senderName} (${msg.senderRole})`} •{' '}
                            {new Date(msg.createdAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit'
                            })}
                          </span>
                          <div
                            className={`max-w-[80%] rounded-2xl px-3.5 py-2 text-sm shadow-2xs ${
                              mine
                                ? 'bg-indigo-600 text-white'
                                : 'border border-slate-200 bg-white text-slate-800'
                            }`}
                          >
                            {msg.body}
                          </div>
                        </div>
                      );
                    })
                  )}
                  <div ref={bottomRef} />
                </div>

                <form onSubmit={handleSend} className="flex gap-2 border-t border-slate-200 pt-3">
                  <input
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    maxLength={2000}
                    placeholder="Type a message..."
                    className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  />
                  <Button type="submit" disabled={sendMutation.isPending || !draft.trim()}>
                    <Send className="h-4 w-4" aria-hidden="true" />
                    Send
                  </Button>
                </form>
              </>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}

export default function MessagesPage() {
  return (
    <RoleGuard allowedRoles={['STUDENT', 'RECRUITER']}>
      <Suspense fallback={<SkeletonCard />}>
        <MessagesContent />
      </Suspense>
    </RoleGuard>
  );
}
