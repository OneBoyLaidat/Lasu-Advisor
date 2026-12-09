import { NextResponse } from 'next/server';
import {
  ensureAuthorizedDirectChat,
  getAuthenticatedPortalContext,
  getMessagesThreads,
  tryReloadChatsSchema,
} from '@/lib/portal/server';
import {
  isSchemaCacheMissingTableError,
  makeDirectChatId,
  parseDirectChatPartnerId,
} from '@/lib/scope';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const ctx = await getAuthenticatedPortalContext();
  if (!ctx.authenticated) {
    return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 });
  }
  if (ctx.incomplete) {
    return NextResponse.json({ error: 'Profile incomplete' }, { status: 409 });
  }

  const { searchParams } = new URL(request.url);
  const chatWith = searchParams.get('chatWith')?.trim() || null;

  const threads = await getMessagesThreads(ctx, chatWith);
  let deepLinkError: string | null = null;
  if (chatWith === ctx.userId) {
    deepLinkError = 'You cannot send a message to yourself.';
  } else if (chatWith && !threads.ensuredChatId) {
    const check = await ensureAuthorizedDirectChat(ctx, chatWith);
    if (!check.ok) {
      deepLinkError = check.error;
    }
  }

  return NextResponse.json({
    ...threads,
    deepLinkError,
  });
}

export async function POST(request: Request) {
  const ctx = await getAuthenticatedPortalContext();
  if (!ctx.authenticated) {
    return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 });
  }
  if (ctx.incomplete) {
    return NextResponse.json({ error: 'Profile incomplete' }, { status: 409 });
  }

  let payload: { chatId?: string; recipientId?: string; body?: string };
  try {
    payload = (await request.json()) as {
      chatId?: string;
      recipientId?: string;
      body?: string;
    };
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  let chatId = (payload.chatId || '').trim();
  const targetRecipientId = (payload.recipientId || '').trim();
  const body = (payload.body || '').trim();

  if (targetRecipientId && targetRecipientId === ctx.userId) {
    return NextResponse.json(
      { error: 'You cannot send a message to yourself.' },
      { status: 400 }
    );
  }

  if (!chatId && targetRecipientId) {
    const ensured = await ensureAuthorizedDirectChat(ctx, targetRecipientId);
    if (!ensured.ok) {
      return NextResponse.json({ error: ensured.error }, { status: ensured.status });
    }
    chatId = ensured.chatId;
  }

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
  let directPartnerId = parseDirectChatPartnerId(chatId);

  if (directPartnerId) {
    const ensured = await ensureAuthorizedDirectChat(ctx, directPartnerId);
    if (!ensured.ok) {
      return NextResponse.json({ error: ensured.error }, { status: ensured.status });
    }
    chatId = ensured.chatId;
    directPartnerId = parseDirectChatPartnerId(chatId);
  }

  if (directPartnerId) {
    const dedupCutoff = new Date(Date.now() - 10 * 1000).toISOString();
    const { data: recentDuplicate } = await writer
      .from('messages')
      .select('id, body, created_at, read_at')
      .eq('sender_id', ctx.userId)
      .eq('recipient_id', directPartnerId)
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
            chat_id: chatId,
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
        sender_id: ctx.userId,
        recipient_id: directPartnerId,
        body,
      })
      .select('id, body, created_at, read_at')
      .single();

    if (insertErr || !inserted) {
      return NextResponse.json(
        { error: insertErr?.message || 'Unable to send message.' },
        { status: 500 }
      );
    }

    await writer.from('notifications').insert({
      user_id: directPartnerId,
      kind: 'message',
      title: `Message from ${ctx.profile.full_name}`,
      body: body.slice(0, 140),
      href: `/dashboard/messages?chatWith=${encodeURIComponent(ctx.userId)}`,
      metadata: { sender_id: ctx.userId },
    });

    return NextResponse.json(
      {
        message: {
          id: inserted.id,
          chat_id: chatId,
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

  let chatRes = await writer
    .from('chats')
    .select('id, student_id, advisor_id, status')
    .eq('id', chatId)
    .maybeSingle();

  if (chatRes.error && isSchemaCacheMissingTableError(chatRes.error, 'chats')) {
    await tryReloadChatsSchema(ctx);
    chatRes = await writer
      .from('chats')
      .select('id, student_id, advisor_id, status')
      .eq('id', chatId)
      .maybeSingle();

    if (chatRes.error && isSchemaCacheMissingTableError(chatRes.error, 'chats') && targetRecipientId) {
      const ensured = await ensureAuthorizedDirectChat(ctx, targetRecipientId);
      if (!ensured.ok) {
        return NextResponse.json({ error: ensured.error }, { status: ensured.status });
      }
      const fallbackChatId = makeDirectChatId(ensured.partnerId);
      const { data: inserted, error: insertErr } = await writer
        .from('messages')
        .insert({
          sender_id: ctx.userId,
          recipient_id: ensured.partnerId,
          body,
        })
        .select('id, body, created_at, read_at')
        .single();

      if (insertErr || !inserted) {
        return NextResponse.json(
          { error: insertErr?.message || 'Unable to send message.' },
          { status: 500 }
        );
      }

      await writer.from('notifications').insert({
        user_id: ensured.partnerId,
        kind: 'message',
        title: `Message from ${ctx.profile.full_name}`,
        body: body.slice(0, 140),
        href: `/dashboard/messages?chatWith=${encodeURIComponent(ctx.userId)}`,
        metadata: { sender_id: ctx.userId },
      });

      return NextResponse.json(
        {
          message: {
            id: inserted.id,
            chat_id: fallbackChatId,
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
  }

  const chat = chatRes.data;
  if (chatRes.error || !chat) {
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

  if (!recipientId || recipientId === ctx.userId || chat.student_id === chat.advisor_id) {
    return NextResponse.json(
      { error: 'You cannot send a message to yourself.' },
      { status: 400 }
    );
  }

  const scopeCheck = await ensureAuthorizedDirectChat(ctx, recipientId);
  if (!scopeCheck.ok) {
    return NextResponse.json(
      { error: scopeCheck.error },
      { status: scopeCheck.status }
    );
  }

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

  await writer.from('notifications').insert({
    user_id: recipientId,
    kind: 'message',
    title: `Message from ${ctx.profile.full_name}`,
    body: body.slice(0, 140),
    href: `/dashboard/messages?chatWith=${encodeURIComponent(ctx.userId)}`,
    metadata: { chat_id: chat.id, sender_id: ctx.userId },
  });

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
  const now = new Date().toISOString();
  const directPartnerId = parseDirectChatPartnerId(chatId);

  if (directPartnerId) {
    await writer
      .from('messages')
      .update({ read_at: now })
      .eq('sender_id', directPartnerId)
      .eq('recipient_id', ctx.userId)
      .is('read_at', null);

    return NextResponse.json({ ok: true, read_at: now });
  }

  let chatRes = await writer
    .from('chats')
    .select('id, student_id, advisor_id')
    .eq('id', chatId)
    .maybeSingle();

  if (chatRes.error && isSchemaCacheMissingTableError(chatRes.error, 'chats')) {
    await tryReloadChatsSchema(ctx);
    chatRes = await writer
      .from('chats')
      .select('id, student_id, advisor_id')
      .eq('id', chatId)
      .maybeSingle();
  }

  const chat = chatRes.data;
  if (!chat || (chat.student_id !== ctx.userId && chat.advisor_id !== ctx.userId)) {
    return NextResponse.json({ error: 'Conversation not found.' }, { status: 404 });
  }

  await writer
    .from('messages')
    .update({ read_at: now })
    .eq('chat_id', chatId)
    .eq('recipient_id', ctx.userId)
    .is('read_at', null);

  return NextResponse.json({ ok: true, read_at: now });
}
