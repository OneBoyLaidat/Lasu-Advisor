import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { AppShell, type NavItem } from '@/components/app-shell';
import { AuthPanel } from '@/components/auth-panel';
import { Icon, type IconName } from '@/components/icons';

export const dynamic = 'force-dynamic';

const NAV_ITEMS: NavItem[] = [
  { href: '#overview', label: 'Overview', icon: 'spark' },
  { href: '#security', label: 'Trust & Privacy', icon: 'shield' },
  { href: '#portal', label: 'Portal Sign-in', icon: 'lock' },
];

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
    try {
      const supabase = await createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user) {
        const { data: profile } = await supabase
          .from('profiles')
          .select('id')
          .eq('id', user.id)
          .maybeSingle();
        if (profile) {
          redirect('/dashboard');
        }
      }
    } catch {
      // Allow rendering the public auth portal if session lookup fails or redirects.
    }
  }

  return (
    <AppShell navItems={NAV_ITEMS} brandHref="/">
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
