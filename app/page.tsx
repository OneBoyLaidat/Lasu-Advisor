import { redirect } from 'next/navigation';
import { createClient as createAdminClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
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
  if (
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  ) {
    let shouldRedirect = false;
    try {
      const supabase = await createClient();
      const authCheck = await Promise.race([
        supabase.auth.getUser(),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
      ]);
      const user = authCheck?.data?.user ?? null;
      if (user) {
        let { data: profile } = await supabase
          .from('profiles')
          .select('id')
          .eq('id', user.id)
          .maybeSingle();

        if (!profile && process.env.SUPABASE_SERVICE_ROLE_KEY) {
          const service = createAdminClient<Database>(
            process.env.NEXT_PUBLIC_SUPABASE_URL,
            process.env.SUPABASE_SERVICE_ROLE_KEY,
            { auth: { autoRefreshToken: false, persistSession: false } }
          );
          const fallback = await service
            .from('profiles')
            .select('id')
            .eq('id', user.id)
            .maybeSingle();
          profile = fallback.data;
        }

        if (profile) {
          shouldRedirect = true;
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
