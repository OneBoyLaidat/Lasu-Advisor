import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { seedDemoDataset } from '@/lib/portal/demo-seed';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const expected = process.env.TEST_PROFILE_SEED_SECRET;
  if (!expected) {
    return NextResponse.json(
      { error: 'Test profile bootstrap is disabled. Set TEST_PROFILE_SEED_SECRET first.' },
      { status: 503 }
    );
  }
  if (request.headers.get('x-test-profile-secret') !== expected) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    return NextResponse.json(
      { error: 'NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.' },
      { status: 503 }
    );
  }

  const service = createClient<Database>(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  try {
    const result = await seedDemoDataset(service);
    return NextResponse.json({
      created: true,
      credentials: result.credentials,
      ids: { ...result.studentIds, ...result.staffIds },
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Bootstrap failed' },
      { status: 500 }
    );
  }
}
