import { NextResponse } from 'next/server';
import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { createClient as createAdminClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import type { Database } from '@/lib/database.types';
import { getSupabaseConfig } from '@/lib/supabase/config';
import {
  DEMO_PROFILES,
  getDemoAuthCredentials,
  seedDemoDataset,
  type DemoProfileKey,
} from '@/lib/portal/demo-seed';

export const dynamic = 'force-dynamic';

const VALID_KEYS = new Set<string>(DEMO_PROFILES.map((p) => p.key));

export async function POST(request: Request) {
  const config = getSupabaseConfig();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!config.configured || !serviceKey) {
    return NextResponse.json(
      {
        error:
          'Demo sign-in requires valid NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, and SUPABASE_SERVICE_ROLE_KEY on the server.',
      },
      { status: 503 }
    );
  }

  const url = config.url;
  const publishable = config.publishableKey;

  let body: { roleKey?: string };
  try {
    body = (await request.json()) as { roleKey?: string };
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const roleKey = (body.roleKey || '').trim() as DemoProfileKey;
  if (!VALID_KEYS.has(roleKey)) {
    return NextResponse.json({ error: 'Unknown demo profile.' }, { status: 400 });
  }

  const creds = getDemoAuthCredentials(roleKey);
  const store = await cookies();
  const pendingCookies: Array<{
    name: string;
    value: string;
    options: CookieOptions;
  }> = [];

  const supabase = createServerClient<Database>(url, publishable, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (cookiesToSet) => {
        cookiesToSet.forEach(({ name, value, options }) => {
          pendingCookies.push({ name, value, options });
          try {
            store.set(name, value, options);
          } catch {
            // Route response cookies below guarantee delivery to the browser.
          }
        });
      },
    },
  });

  let signInResult = await supabase.auth.signInWithPassword({
    email: creds.email,
    password: creds.password,
  });

  if (signInResult.error || !signInResult.data.session) {
    const service = createAdminClient<Database>(url, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    try {
      await seedDemoDataset(service, { syncAuthEmail: creds.email });
    } catch (err) {
      return NextResponse.json(
        {
          error:
            err instanceof Error
              ? err.message
              : 'Could not provision demo profiles.',
        },
        { status: 500 }
      );
    }

    pendingCookies.length = 0;
    signInResult = await supabase.auth.signInWithPassword({
      email: creds.email,
      password: creds.password,
    });
  }

  if (signInResult.error || !signInResult.data.session) {
    return NextResponse.json(
      {
        error:
          signInResult.error?.message ||
          'Demo sign-in did not produce an active session.',
      },
      { status: 401 }
    );
  }

  const response = NextResponse.json({
    ok: true,
    redirectTo: '/dashboard',
  });

  for (const cookie of pendingCookies) {
    response.cookies.set(cookie.name, cookie.value, cookie.options);
  }

  return response;
}
