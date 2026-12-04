import { NextResponse } from 'next/server';
import { createClient as createUserClient } from '@/lib/supabase/server';
import { createClient } from '@supabase/supabase-js';

export const dynamic = 'force-dynamic';

async function requireAdmin() {
  const actor = await createUserClient();
  const {
    data: { user },
  } = await actor.auth.getUser();
  if (!user) {
    return { error: NextResponse.json({ error: 'Unauthenticated' }, { status: 401 }) };
  }

  const { data: profile } = await actor
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single();
  if (profile?.role !== 'admin') {
    return {
      error: NextResponse.json(
        { error: 'Administrator access required' },
        { status: 403 }
      ),
    };
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    return {
      error: NextResponse.json(
        { error: 'SUPABASE_SERVICE_ROLE_KEY is not configured.' },
        { status: 503 }
      ),
    };
  }

  const service = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  return { actorId: user.id, service };
}

export async function GET() {
  const auth = await requireAdmin();
  if ('error' in auth) return auth.error;

  const { data, error } = await auth.service
    .from('password_reset_requests')
    .select('id, user_id, account_type, identifier, note, status, created_at')
    .eq('status', 'pending')
    .order('created_at', { ascending: false })
    .limit(25);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ requests: data ?? [] });
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if ('error' in auth) return auth.error;

  const payload = (await request.json()) as {
    requestId?: string;
    userId?: string;
    accountType?: 'student' | 'staff';
    identifier?: string;
    newPassword?: string;
    action?: 'complete' | 'dismiss';
  };

  if (payload.action === 'dismiss' && payload.requestId) {
    const { error } = await auth.service
      .from('password_reset_requests')
      .update({
        status: 'dismissed',
        resolved_by: auth.actorId,
        resolved_at: new Date().toISOString(),
      })
      .eq('id', payload.requestId);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  }

  const newPassword = payload.newPassword || '';
  if (newPassword.length < 8) {
    return NextResponse.json(
      { error: 'Temporary password must be at least 8 characters.' },
      { status: 400 }
    );
  }

  let targetUserId = payload.userId;
  if (!targetUserId && payload.identifier) {
    const { data: lookupData } = await auth.service.rpc(
      'lookup_recovery_account',
      {
        target_account_type: payload.accountType === 'staff' ? 'staff' : 'student',
        target_identifier: payload.identifier,
      }
    );
    const row = Array.isArray(lookupData) ? lookupData[0] : lookupData;
    targetUserId = row?.user_id;
  }

  if (!targetUserId) {
    return NextResponse.json(
      { error: 'No matching account found for this reset request.' },
      { status: 404 }
    );
  }

  const { error: updateError } = await auth.service.auth.admin.updateUserById(
    targetUserId,
    { password: newPassword }
  );
  if (updateError) {
    return NextResponse.json({ error: updateError.message }, { status: 400 });
  }

  if (payload.requestId) {
    await auth.service
      .from('password_reset_requests')
      .update({
        status: 'completed',
        resolved_by: auth.actorId,
        resolved_at: new Date().toISOString(),
      })
      .eq('id', payload.requestId);
  }

  await auth.service.from('audit_events').insert({
    actor_id: auth.actorId,
    action: 'admin_password_reset',
    entity_type: 'profile',
    entity_id: targetUserId,
    metadata: { request_id: payload.requestId ?? null },
  });

  return NextResponse.json({ ok: true });
}
