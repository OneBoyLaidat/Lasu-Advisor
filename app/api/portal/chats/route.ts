import { NextResponse } from 'next/server';
import {
  getAuthenticatedPortalContext,
  getMessagesThreads,
} from '@/lib/portal/server';

export const dynamic = 'force-dynamic';

export async function GET() {
  const ctx = await getAuthenticatedPortalContext();
  if (!ctx.authenticated) {
    return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 });
  }
  if (ctx.incomplete) {
    return NextResponse.json({ error: 'Profile incomplete' }, { status: 409 });
  }

  const threads = await getMessagesThreads(ctx);
  return NextResponse.json(threads);
}

export async function POST(request: Request) {
  const ctx = await getAuthenticatedPortalContext();
  if (!ctx.authenticated) {
    return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 });
  }
  if (ctx.incomplete) {
    return NextResponse.json({ error: 'Profile incomplete' }, { status: 409 });
  }

  let payload: { chatId?: string; body?: string };
  try {
    payload = (await request.json()) as { chatId?: string; body?: string };
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const chatId = (payload.chatId || '').trim();
  const body = (payload.body || '').trim();
  if (!chatId) {
    return NextResponse.json({ error: 'Chat ID is required.' }, { status: 400 });
  }
  if (body.length < 1 || body.length > 10000) {
    return NextResponse.json(
      { error: 'Message must be between 1 and 10,000 characters.' },
      { status: 400 }
    );
  }

  const writer = ctx.service ?? ctx.supabase;
  const { data: chat, error: chatErr } = await writer
    .from('chats')
    .select('id, student_id, advisor_id, status')
    .eq('id', chatId)
    .maybeSingle();

  if (chatErr || !chat) {
    return NextResponse.json({ error: 'Conversation not found.' }, { status: 404 });
  }

  const isParticipant =
    chat.student_id === ctx.userId || chat.advisor_id === ctx.userId;
  if (!isParticipant) {
    return NextResponse.json(
      { error: 'You are not a participant in this conversation.' },
      { status: 403 }
    );
  }

  if (chat.status !== 'active') {
    return NextResponse.json(
      {
        error:
          'This conversation is archived and read-only. Use your active advisor chat to send new messages.',
      },
      { status: 409 }
    );
  }

  const recipientId =
    chat.student_id === ctx.userId ? chat.advisor_id : chat.student_id;

  const dedupCutoff = new Date(Date.now() - 10 * 1000).toISOString();
  const { data: recentDuplicate } = await writer
    .from('messages')
    .select('id, chat_id, body, created_at, read_at')
    .eq('chat_id', chat.id)
    .eq('sender_id', ctx.userId)
    .eq('body', body)
    .gte('created_at', dedupCutoff)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (recentDuplicate) {
    return NextResponse.json(
      {
        idempotent: true,
        message: {
          id: recentDuplicate.id,
          chat_id: recentDuplicate.chat_id ?? chat.id,
          body: recentDuplicate.body,
          created_at: recentDuplicate.created_at,
          read_at: recentDuplicate.read_at,
          is_mine: true,
          sender_name: ctx.profile.full_name,
        },
      },
      { status: 200 }
    );
  }

  const { data: inserted, error: insertErr } = await writer
    .from('messages')
    .insert({
      chat_id: chat.id,
      sender_id: ctx.userId,
      recipient_id: recipientId,
      body,
    })
    .select('id, chat_id, body, created_at, read_at')
    .single();

  if (insertErr || !inserted) {
    return NextResponse.json(
      { error: insertErr?.message || 'Unable to send message.' },
      { status: 500 }
    );
  }

  await writer
    .from('chats')
    .update({ updated_at: inserted.created_at })
    .eq('id', chat.id);

  return NextResponse.json(
    {
      message: {
        id: inserted.id,
        chat_id: inserted.chat_id ?? chat.id,
        body: inserted.body,
        created_at: inserted.created_at,
        read_at: inserted.read_at,
        is_mine: true,
        sender_name: ctx.profile.full_name,
      },
    },
    { status: 201 }
  );
}

export async function PATCH(request: Request) {
  const ctx = await getAuthenticatedPortalContext();
  if (!ctx.authenticated) {
    return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 });
  }
  if (ctx.incomplete) {
    return NextResponse.json({ error: 'Profile incomplete' }, { status: 409 });
  }

  let payload: { chatId?: string };
  try {
    payload = (await request.json()) as { chatId?: string };
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const chatId = (payload.chatId || '').trim();
  if (!chatId) {
    return NextResponse.json({ error: 'Chat ID is required.' }, { status: 400 });
  }

  const writer = ctx.service ?? ctx.supabase;
  const { data: chat } = await writer
    .from('chats')
    .select('id, student_id, advisor_id')
    .eq('id', chatId)
    .maybeSingle();

  if (!chat || (chat.student_id !== ctx.userId && chat.advisor_id !== ctx.userId)) {
    return NextResponse.json({ error: 'Conversation not found.' }, { status: 404 });
  }

  const now = new Date().toISOString();
  await writer
    .from('messages')
    .update({ read_at: now })
    .eq('chat_id', chatId)
    .eq('recipient_id', ctx.userId)
    .is('read_at', null);

  return NextResponse.json({ ok: true, read_at: now });
}
