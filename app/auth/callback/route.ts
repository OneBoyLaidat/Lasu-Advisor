import { NextResponse } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import type { Database } from '@/lib/database.types';

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get('code');
  const nextParam = searchParams.get('next') ?? '/dashboard';
  const safeNext = nextParam.startsWith('/') && !nextParam.startsWith('//') ? nextParam : '/dashboard';

  if (!code) {
    return NextResponse.redirect(`${origin}/?auth_error=missing_code`);
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    return NextResponse.redirect(`${origin}/?auth_error=config_missing`);
  }

  try {
    const store = await cookies();
    const supabase = createServerClient<Database>(url, key, {
      cookies: {
        getAll: () => store.getAll(),
        setAll: (items) => {
          items.forEach(({ name, value, options }) => {
            store.set(name, value, options);
          });
        },
      },
    });

    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      return NextResponse.redirect(`${origin}/?auth_error=callback_failed`);
    }
  } catch {
    return NextResponse.redirect(`${origin}/?auth_error=callback_failed`);
  }

  return NextResponse.redirect(`${origin}${safeNext}`);
}
