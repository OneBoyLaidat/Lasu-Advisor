'use client';

import { createBrowserClient } from '@supabase/ssr';
import type { Database } from '../database.types';

let client: ReturnType<typeof createBrowserClient<Database>> | undefined;

export function createClient() {
  if (!client) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
    const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
    if (!url || !key || /your[_-]?project\.supabase\.co/i.test(url)) {
      throw new Error(
        'Supabase configuration is missing. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.'
      );
    }
    client = createBrowserClient<Database>(url, key);
  }
  return client;
}
