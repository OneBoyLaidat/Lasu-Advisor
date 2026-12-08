import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { createClient as createAdminClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import {
  getSupabaseConfig,
  hasSupabaseAuthCookie,
  withTimeout,
} from '@/lib/supabase/config';
import { AppShell } from '@/components/app-shell';
import { AuthPanel } from '@/components/auth-panel';
import { Icon, type IconName } from '@/components/icons';
import type { Database } from '@/lib/database.types';

export const dynamic = 'force-dynamic';

const PILLARS: Array<{ icon: IconName; title: string; copy: string }> = [
  {
    icon: 'scan',
    title: 'Client-side OCR Check',
    copy: 'Verifies your matriculation number locally before saving academic records.',
  },
  {
    icon: 'message',
    title: 'Scoped Advising',
    copy: 'Direct encrypted channels strictly bounded by cohort and departmental hierarchy.',
  },
  {
    icon: 'shield',
    title: 'Zero-Noise Privacy',
    copy: 'Student authentication uses matriculation IDs—never personal email addresses.',
  },
];

const ROLES = [
  'Students',
  'Level Advisers',
  'Heads of Department',
  'Deans',
  'Administrators',
];

export default async function Home() {
  const config = getSupabaseConfig();
  if (config.configured) {
    let shouldRedirect = false;
    try {
      const store = await cookies();
      if (hasSupabaseAuthCookie(store.getAll())) {
        const supabase = await createClient();
        const authCheck = await withTimeout(supabase.auth.getUser(), 2500, null);
        const user = authCheck?.data?.user ?? null;
        if (user) {
          const profileRes = await withTimeout(
            Promise.resolve(
              supabase.from('profiles').select('id').eq('id', user.id).maybeSingle()
            ),
            2500,
            { data: null, error: null } as unknown as { data: { id: string } | null }
          );
          let profile = profileRes?.data ?? null;

          if (!profile && process.env.SUPABASE_SERVICE_ROLE_KEY) {
            const service = createAdminClient<Database>(
              config.url,
              process.env.SUPABASE_SERVICE_ROLE_KEY,
              { auth: { autoRefreshToken: false, persistSession: false } }
            );
            const fallback = await withTimeout(
              Promise.resolve(
                service.from('profiles').select('id').eq('id', user.id).maybeSingle()
              ),
              2500,
              { data: null, error: null } as unknown as { data: { id: string } | null }
            );
            profile = fallback?.data ?? null;
          }

          if (profile) {
            shouldRedirect = true;
          }
        }
      }
    } catch {
      // Allow rendering the public auth portal if session lookup fails.
    }

    if (shouldRedirect) {
      redirect('/dashboard');
    }
  }

  return (
    <AppShell brandHref="/">
      <main className="page">
        <section className="hero" id="overview">
          <div className="hero-copy-col">
            <span className="eyebrow">
              <Icon name="graduation" size={14} />
              <span>Lagos State University · Academic Portal</span>
            </span>

            <h1 className="hero-title">
              Academic decisions backed by <em>trusted</em> results.
            </h1>

            <p className="hero-subtitle">
              A unified advising workspace connecting students, level advisers,
              departmental heads, and faculty leadership with verified academic
              records and scoped real-time communication.
            </p>

            <div className="pillar-grid" id="security">
              {PILLARS.map((pillar) => (
                <article className="pillar-item" key={pillar.title}>
                  <div className="pillar-icon">
                    <Icon name={pillar.icon} size={17} />
                  </div>
                  <strong>{pillar.title}</strong>
                  <p>{pillar.copy}</p>
                </article>
              ))}
            </div>

            <div className="role-strip" aria-label="Supported institutional roles">
              <span className="role-strip-label">Built for:</span>
              {ROLES.map((role) => (
                <span className="role-pill" key={role}>
                  <Icon name="check" size={12} />
                  {role}
                </span>
              ))}
            </div>
          </div>

          <div id="portal">
            <AuthPanel />
          </div>
        </section>
      </main>
    </AppShell>
  );
}
