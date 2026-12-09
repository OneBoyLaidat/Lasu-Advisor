import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import {
  ensureAuthorizedDirectChat,
  getAuthenticatedPortalContext,
  getMessagesThreads,
} from '@/lib/portal/server';
import { MessagesView } from '@/components/messages-view';

export const dynamic = 'force-dynamic';

export default async function MessagesPage({
  searchParams,
}: {
  searchParams: Promise<{ chatWith?: string }>;
}) {
  const ctx = await getAuthenticatedPortalContext();
  if (!ctx.authenticated) {
    redirect('/');
  }
  if (ctx.incomplete) {
    return null;
  }

  const resolvedParams = await searchParams;
  const chatWith = resolvedParams?.chatWith?.trim() || null;
  const { activeChats, archivedChats, ensuredChatId } = await getMessagesThreads(
    ctx,
    chatWith
  );

  let initialDeepLinkError: string | null = null;
  if (chatWith === ctx.userId) {
    initialDeepLinkError = 'You cannot send a message to yourself.';
  } else if (chatWith && !ensuredChatId) {
    const check = await ensureAuthorizedDirectChat(ctx, chatWith);
    if (!check.ok) {
      initialDeepLinkError = check.error;
    }
  }

  return (
    <Suspense fallback={null}>
      <MessagesView
        currentUserId={ctx.userId}
        profile={ctx.profile}
        initialActiveChats={activeChats}
        initialArchivedChats={archivedChats}
        initialChatWith={chatWith}
        initialEnsuredChatId={ensuredChatId}
        initialDeepLinkError={initialDeepLinkError}
      />
    </Suspense>
  );
}
