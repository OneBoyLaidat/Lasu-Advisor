import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import {
  getSupabaseConfig,
  hasSupabaseAuthCookie,
  withTimeout,
} from '@/lib/supabase/config';

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  const config = getSupabaseConfig();
  if (!config.configured || !hasSupabaseAuthCookie(request.cookies.getAll())) {
    return response;
  }

  try {
    const supabase = createServerClient(config.url, config.publishableKey, {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (cookiesToSet) => {
          cookiesToSet.forEach(({ name, value }) => {
            request.cookies.set(name, value);
          });
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => {
            response.cookies.set(name, value, options);
          });
        },
      },
    });

    await withTimeout(supabase.auth.getUser(), 2500, null);
  } catch {
    // Allow requests through if session refresh fails transiently.
  }

  return response;
}

export const config = {
  matcher: ['/', '/dashboard/:path*'],
};
