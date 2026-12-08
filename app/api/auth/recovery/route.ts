import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { normalizeMatric } from '@/lib/identity';
import { getSupabaseConfig } from '@/lib/supabase/config';

export const dynamic = 'force-dynamic';

type RecoveryPayload =
  | {
      action: 'lookup';
      accountType: 'student' | 'staff';
      identifier: string;
    }
  | {
      action: 'verify_and_reset';
      accountType: 'student' | 'staff';
      identifier: string;
      answer: string;
      newPassword: string;
    }
  | {
      action: 'request_admin_reset';
      accountType: 'student' | 'staff';
      identifier: string;
      note?: string;
    };

function getServiceClient() {
  const config = getSupabaseConfig();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!config.configured || !serviceKey) return null;
  return createClient(config.url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function cleanIdentifier(accountType: 'student' | 'staff', raw: string) {
  return accountType === 'student'
    ? normalizeMatric(raw)
    : raw.trim().toLowerCase();
}

export async function POST(request: Request) {
  const service = getServiceClient();
  if (!service) {
    return NextResponse.json(
      {
        error:
          'Password recovery service requires SUPABASE_SERVICE_ROLE_KEY to be configured on the server.',
      },
      { status: 503 }
    );
  }

  let body: RecoveryPayload;
  try {
    body = (await request.json()) as RecoveryPayload;
  } catch {
    return NextResponse.json({ error: 'Invalid request payload.' }, { status: 400 });
  }

  const accountType = body.accountType === 'staff' ? 'staff' : 'student';
  const identifier = cleanIdentifier(accountType, body.identifier || '');
  if (identifier.length < 3) {
    return NextResponse.json(
      {
        error:
          accountType === 'student'
            ? 'Enter a valid matriculation or registration number.'
            : 'Enter a valid staff email or staff ID.',
      },
      { status: 400 }
    );
  }

  if (body.action === 'lookup') {
    const { data, error } = await service.rpc('lookup_recovery_account', {
      target_account_type: accountType,
      target_identifier: identifier,
    });

    if (error) {
      return NextResponse.json(
        { error: 'Unable to check recovery options. Ensure the latest database migration is applied.' },
        { status: 500 }
      );
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (!row) {
      return NextResponse.json({
        found: false,
        hasQuestion: false,
        securityQuestion: null,
      });
    }

    return NextResponse.json({
      found: true,
      hasQuestion: Boolean(row.has_question),
      securityQuestion: row.security_question ?? null,
    });
  }

  if (body.action === 'verify_and_reset') {
    const answer = (body.answer || '').trim();
    const newPassword = body.newPassword || '';
    if (answer.length < 2) {
      return NextResponse.json(
        { error: 'Please enter your security answer.' },
        { status: 400 }
      );
    }
    if (newPassword.length < 8) {
      return NextResponse.json(
        { error: 'New password must be at least 8 characters.' },
        { status: 400 }
      );
    }

    const { data: lookupData, error: lookupError } = await service.rpc(
      'lookup_recovery_account',
      {
        target_account_type: accountType,
        target_identifier: identifier,
      }
    );
    if (lookupError) {
      return NextResponse.json({ error: lookupError.message }, { status: 500 });
    }

    const account = Array.isArray(lookupData) ? lookupData[0] : lookupData;
    if (!account || !account.has_question) {
      return NextResponse.json(
        {
          error:
            'No self-service security question is configured for this account. Submit an administrator reset request instead.',
        },
        { status: 404 }
      );
    }

    const { data: verified, error: verifyError } = await service.rpc(
      'verify_recovery_answer',
      {
        target_user_id: account.user_id,
        candidate_answer: answer,
      }
    );
    if (verifyError) {
      return NextResponse.json({ error: verifyError.message }, { status: 500 });
    }
    if (!verified) {
      return NextResponse.json(
        { error: 'The security answer does not match our records.' },
        { status: 403 }
      );
    }

    const { error: updateError } = await service.auth.admin.updateUserById(
      account.user_id,
      { password: newPassword }
    );
    if (updateError) {
      return NextResponse.json({ error: updateError.message }, { status: 400 });
    }

    await service.from('audit_events').insert({
      actor_id: account.user_id,
      action: 'password_recovered_security_question',
      entity_type: 'profile',
      entity_id: account.user_id,
      metadata: { account_type: accountType },
    });

    return NextResponse.json({
      ok: true,
      message: 'Your password has been updated. You can now sign in with your new password.',
    });
  }

  if (body.action === 'request_admin_reset') {
    const { data: lookupData } = await service.rpc('lookup_recovery_account', {
      target_account_type: accountType,
      target_identifier: identifier,
    });
    const account = Array.isArray(lookupData) ? lookupData[0] : lookupData;

    const { error: insertError } = await service
      .from('password_reset_requests')
      .insert({
        user_id: account?.user_id ?? null,
        account_type: accountType,
        identifier,
        note: body.note?.trim().slice(0, 400) || null,
        status: 'pending',
      });

    if (insertError) {
      return NextResponse.json({ error: insertError.message }, { status: 500 });
    }

    return NextResponse.json({
      ok: true,
      message:
        'Your password reset request has been logged for an administrator. Contact your departmental administrator or level adviser for your temporary password.',
    });
  }

  return NextResponse.json({ error: 'Unsupported recovery action.' }, { status: 400 });
}
