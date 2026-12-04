import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { getAuthenticatedPortalContext } from '@/lib/portal/server';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const ctx = await getAuthenticatedPortalContext();
  if (!ctx.authenticated) {
    return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 });
  }
  if (ctx.incomplete) {
    return NextResponse.json({ error: 'Profile incomplete' }, { status: 409 });
  }

  let customCode = '';
  try {
    const body = (await request.json()) as { customCode?: string };
    customCode = (body.customCode || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  } catch {
    // Allow empty body to auto-generate a new access code
  }

  if (customCode && (customCode.length < 6 || customCode.length > 24)) {
    return NextResponse.json(
      { error: 'Access code must be between 6 and 24 alphanumeric characters.' },
      { status: 400 }
    );
  }

  const nextCode =
    customCode ||
    `LASU-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

  const writer = ctx.service ?? ctx.supabase;
  const { error } = await writer
    .from('profiles')
    .update({
      access_code: nextCode,
      updated_at: new Date().toISOString(),
    })
    .eq('id', ctx.userId);

  if (error) {
    return NextResponse.json(
      { error: error.message || 'Unable to update access code.' },
      { status: 500 }
    );
  }

  return NextResponse.json({ access_code: nextCode });
}
