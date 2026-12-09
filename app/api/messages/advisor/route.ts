import { NextResponse } from 'next/server';
import {
  ensureActiveStudentAdvisorChat,
  ensureAuthorizedDirectChat,
  getAuthenticatedPortalContext,
  getMessagesThreads,
  resolveAdvisorIdForStudent,
  tryReloadChatsSchema,
} from '@/lib/portal/server';
import {
  isSchemaCacheMissingTableError,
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

  if (ctx.profile.role === 'student') {
    const activeAdvisorThread = threads.activeChats[0] ?? null;
    return NextResponse.json({
      advisor: ctx.profile.assigned_advisor ?? null,
      activeThread: activeAdvisorThread,
      archivedThreads: threads.archivedChats,
    });
  }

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

  let payload: { body?: string; chatId?: string };
  try {
    payload = (await request.json()) as typeof payload;
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const body = (payload.body || '').trim();
  if (body.length < 1 || body.length > 10000) {
    return NextResponse.json(
      { error: 'Message must be between 1 and 10,000 characters.' },
      { status: 400 }
    );
  }

  const writer = ctx.service ?? ctx.supabase;

  if (ctx.profile.role === 'student') {
    const advisorId = await resolveAdvisorIdForStudent(ctx, ctx.userId);
    if (!advisorId) {
      return NextResponse.json(
        {
          error:
            'No level advisor has been assigned to your cohort yet. Contact your Head of Department.',
        },
        { status: 409 }
      );
    }
    if (advisorId === ctx.userId) {
      return NextResponse.json(
        { error: 'You cannot send a message to yourself.' },
        { status: 400 }
      );
    }

    const chatId = await ensureActiveStudentAdvisorChat(ctx, ctx.userId, advisorId);
    if (!chatId) {
      return NextResponse.json(
        { error: 'Unable to open direct chat with your assigned level advisor.' },
        { status: 500 }
      );
    }

    const isDirectFallback = Boolean(parseDirectChatPartnerId(chatId));

    const { data: inserted, error: insertErr } = isDirectFallback
      ? await writer
          .from('messages')
          .insert({
            sender_id: ctx.userId,
            recipient_id: advisorId,
            body,
          })
          .select('id, body, created_at, read_at')
          .single()
      : await writer
          .from('messages')
          .insert({
            chat_id: chatId,
            sender_id: ctx.userId,
            recipient_id: advisorId,
            body,
          })
          .select('id, chat_id, body, created_at, read_at')
          .single();

    if (insertErr || !inserted) {
      return NextResponse.json(
        { error: insertErr?.message || 'Unable to send message to advisor.' },
        { status: 500 }
      );
    }

    if (!isDirectFallback) {
      await writer
        .from('chats')
        .update({ updated_at: inserted.created_at })
        .eq('id', chatId);
    }

    await writer.from('notifications').insert({
      user_id: advisorId,
      kind: 'message',
      title: `Message from ${ctx.profile.full_name}`,
      body: body.slice(0, 140),
      href: `/dashboard/messages?chatWith=${encodeURIComponent(ctx.userId)}`,
      metadata: { chat_id: chatId, student_id: ctx.userId },
    });

    return NextResponse.json(
      {
        message: {
          id: inserted.id,
          chat_id:
            'chat_id' in inserted && inserted.chat_id ? inserted.chat_id : chatId,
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

  // Staff sending via chatId
  let chatId = (payload.chatId || '').trim();
  if (!chatId) {
    return NextResponse.json({ error: 'Chat ID is required.' }, { status: 400 });
  }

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
  }

  const chat = chatRes.data;
  if (!chat || (chat.student_id !== ctx.userId && chat.advisor_id !== ctx.userId)) {
    return NextResponse.json({ error: 'Conversation not found.' }, { status: 404 });
  }
  if (chat.status !== 'active') {
    return NextResponse.json(
      { error: 'This archived conversation is read-only.' },
      { status: 409 }
    );
  }

  const recipientId = chat.student_id === ctx.userId ? chat.advisor_id : chat.student_id;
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
