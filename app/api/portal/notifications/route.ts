import { NextResponse } from 'next/server';
import { getAuthenticatedPortalContext } from '@/lib/portal/server';

export const dynamic = 'force-dynamic';

export async function GET() {
  const ctx = await getAuthenticatedPortalContext();
  if (!ctx.authenticated) {
    return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 });
  }
  if (ctx.incomplete) {
    return NextResponse.json({ error: 'Profile incomplete' }, { status: 409 });
  }

  return NextResponse.json({
    notifications: ctx.notifications,
    unreadCount: ctx.unreadNotificationsCount,
  });
}

export async function PATCH(request: Request) {
  const ctx = await getAuthenticatedPortalContext();
  if (!ctx.authenticated) {
    return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 });
  }
  if (ctx.incomplete) {
    return NextResponse.json({ error: 'Profile incomplete' }, { status: 409 });
  }

  let notificationId: string | null = null;
  try {
    const body = (await request.json()) as { notificationId?: string };
    notificationId = body.notificationId?.trim() || null;
  } catch {
    // Mark all read if no body supplied
  }

  const writer = ctx.service ?? ctx.supabase;
  const now = new Date().toISOString();

  let query = writer
    .from('notifications')
    .update({ read_at: now })
    .eq('user_id', ctx.userId)
    .is('read_at', null);

  if (notificationId) {
    query = query.eq('id', notificationId);
  }

  await query;
  return NextResponse.json({ ok: true, read_at: now });
}
