import { redirect } from 'next/navigation';
import {
  getAuthenticatedPortalContext,
  getMessagesThreads,
} from '@/lib/portal/server';
import { MessagesView } from '@/components/messages-view';

export const dynamic = 'force-dynamic';

export default async function MessagesPage() {
  const ctx = await getAuthenticatedPortalContext();
  if (!ctx.authenticated) {
    redirect('/');
  }
  if (ctx.incomplete) {
    return null;
  }

  const { activeChats, archivedChats } = await getMessagesThreads(ctx);

  return (
    <MessagesView
      profile={ctx.profile}
      initialActiveChats={activeChats}
      initialArchivedChats={archivedChats}
    />
  );
}
