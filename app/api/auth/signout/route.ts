import { NextResponse } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import type { Database } from '@/lib/database.types';

export async function POST(request: Request) {
  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (url && key) {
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
      await supabase.auth.signOut();
    }
  } catch {
    // Always redirect back to home even if cookie cleanup throws.
  }

  const { origin } = new URL(request.url);
  return NextResponse.redirect(`${origin}/`, { status: 303 });
}
