import { redirect } from 'next/navigation';
import {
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
  const { activeChats, archivedChats } = await getMessagesThreads(ctx, chatWith);

  return (
    <MessagesView
      profile={ctx.profile}
      initialActiveChats={activeChats}
      initialArchivedChats={archivedChats}
      initialChatWith={chatWith}
    />
  );
}
