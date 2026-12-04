'use client';

import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/browser';
import type { Profile, Role } from '@/lib/types';
import { AppShell, type NavItem } from './app-shell';
import { BrandLogoMark } from './brand';
import { Icon, type IconName } from './icons';
import { MessageCentre } from './message-centre';
import { OcrUploader } from './ocr-uploader';

const ROLE_TITLES: Record<Role, string> = {
  student: 'Student workspace',
  lecturer: 'Level adviser workspace',
  hod: 'Departmental control',
  dean: 'Faculty insight',
  admin: 'System administration',
};

const ROLE_SCOPES: Record<Role, { summary: string; points: string[] }> = {
  student: {
    summary:
      'Submit locally verified academic result slips and communicate securely with your assigned level adviser.',
    points: [
      'OCR inspects only your matriculation/registration number; names are never compared.',
      'Result submissions are locked to your verified student identity.',
      'Direct messaging is strictly scoped to your assigned level adviser.',
    ],
  },
  lecturer: {
    summary:
      'Review academic submissions and advise students within your assigned cohort.',
    points: [
      'Access student records strictly within your assigned level and programme.',
      'Track at-risk indicators across your advising cohort.',
      'Communicate directly with assigned students and your Head of Department.',
    ],
  },
  hod: {
    summary:
      'Oversee departmental cohorts, level adviser assignments, and academic result integrity.',
    points: [
      'Review aggregate departmental submissions and progression metrics.',
      'Coordinate advising coverage across departmental levels.',
      'Exchange scoped guidance with departmental lecturers and your Faculty Dean.',
    ],
  },
  dean: {
    summary:
      'Monitor faculty-wide academic intelligence and departmental advising performance.',
    points: [
      'Inspect faculty-level submission volumes and at-risk trends.',
      'Maintain academic oversight across all departments in your faculty.',
      'Communicate directly with Heads of Department within your faculty.',
    ],
  },
  admin: {
    summary:
      'Provision staff accounts, manage institutional structure, and audit system events.',
    points: [
      'Create confirmed staff accounts for lecturers, HODs, and Deans.',
      'Maintain faculty, department, and active academic term definitions.',
      'Audit verification events and communicate across all institutional roles.',
    ],
  },
};

type DashboardSummary = {
  academic_records?: number;
  unread_messages?: number;
  at_risk_students?: number;
};

function getInitials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

export function Dashboard({ profile }: { profile: Profile }) {
  const [metrics, setMetrics] = useState<DashboardSummary | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const supabase = createClient();

  useEffect(() => {
    supabase.rpc('dashboard_summary').then(({ data, error }) => {
      if (!error && data && typeof data === 'object') {
        setMetrics(data as DashboardSummary);
      }
    });
  }, [supabase]);

  async function handleSignOut() {
    setSigningOut(true);
    await supabase.auth.signOut();
    location.assign('/');
  }

  const navItems: NavItem[] = [
    { href: '#overview', label: 'Overview', icon: 'award' },
    ...(profile.role === 'student'
      ? [{ href: '#verification', label: 'Result OCR', icon: 'scan' as IconName }]
      : []),
    { href: '#messages', label: 'Messages', icon: 'message' },
    { href: '#scope', label: 'Access Scope', icon: 'shield' },
  ];

  const kpis: Array<{
    label: string;
    value: string | number;
    note: string;
    icon: IconName;
  }> = [
    {
      label: 'Academic records',
      value: metrics?.academic_records ?? '—',
      note:
        profile.role === 'student'
          ? 'Verified submissions on file'
          : 'Scoped submissions in view',
      icon: 'fileText',
    },
    {
      label: 'Unread messages',
      value: metrics?.unread_messages ?? '—',
      note: 'Awaiting your review',
      icon: 'message',
    },
    {
      label: 'At-risk students',
      value: metrics?.at_risk_students ?? '—',
      note: 'Flagged for adviser follow-up',
      icon: 'alert',
    },
  ];

  const scope = ROLE_SCOPES[profile.role];
  const identifierLabel =
    profile.role === 'student'
      ? profile.matric_no || 'Matric pending'
      : profile.staff_id || profile.email || 'Staff ID';

  return (
    <AppShell
      navItems={navItems}
      brandHref="/dashboard"
      userBadge={{ name: profile.full_name, role: profile.role }}
      onSignOut={handleSignOut}
      signingOut={signingOut}
    >
      <main className="page">
        <header className="dash-header" id="overview">
          <div className="dash-header-brand">
            <BrandLogoMark size={56} className="dash-header-mark" />
            <div className="dash-title-group">
              <span className="eyebrow">
                <Icon name="shield" size={13} />
                <span>{profile.role.toUpperCase()} PORTAL</span>
              </span>
              <h1 className="dash-title">{ROLE_TITLES[profile.role]}</h1>
              <p className="dash-subtitle">
                Welcome back, <strong>{profile.full_name}</strong>.{' '}
                {profile.department || profile.faculty || 'Lagos State University'}
              </p>
            </div>
          </div>

          <div className="profile-chip">
            <div className="profile-avatar" aria-hidden="true">
              {getInitials(profile.full_name) || 'LA'}
            </div>
            <div className="profile-chip-meta">
              <strong>{profile.full_name}</strong>
              <span className="mono">{identifierLabel}</span>
            </div>
          </div>
        </header>

        <div className="dashboard-grid">
          <section className="metrics-row" aria-label="Key academic metrics">
            {kpis.map((kpi) => (
              <article className="card metric-card" key={kpi.label}>
                <div className="metric-top">
                  <span className="metric-label">{kpi.label}</span>
                  <span className="metric-icon">
                    <Icon name={kpi.icon} size={17} />
                  </span>
                </div>
                <strong className="metric-value">{String(kpi.value)}</strong>
                <span className="metric-note">{kpi.note}</span>
              </article>
            ))}
          </section>

          <div className="workspace-col">
            {profile.role === 'student' ? (
              <OcrUploader matricNo={profile.matric_no ?? ''} />
            ) : null}
            <MessageCentre />
          </div>

          <aside className="side-col">
            <section
              className="card panel"
              id="scope"
              aria-labelledby="scope-heading"
            >
              <div className="panel-header">
                <div className="panel-title-wrap">
                  <div className="panel-icon">
                    <Icon name="shield" size={19} />
                  </div>
                  <div>
                    <h2 className="panel-title" id="scope-heading">
                      {profile.role === 'admin'
                        ? 'Administration scope'
                        : 'Access scope'}
                    </h2>
                    <p className="panel-copy">{scope.summary}</p>
                  </div>
                </div>
              </div>

              <ul className="scope-list">
                {scope.points.map((point) => (
                  <li key={point}>
                    <Icon name="checkCircle" size={16} />
                    <span>{point}</span>
                  </li>
                ))}
              </ul>

              <div className="info-grid">
                <div className="info-tile">
                  <span>Role</span>
                  <strong style={{ textTransform: 'capitalize' }}>
                    {profile.role}
                  </strong>
                </div>
                <div className="info-tile">
                  <span>{profile.role === 'student' ? 'Matric No.' : 'Staff ID'}</span>
                  <strong className="mono">{identifierLabel}</strong>
                </div>
                <div className="info-tile">
                  <span>Department</span>
                  <strong>{profile.department || 'University-wide'}</strong>
                </div>
                <div className="info-tile">
                  <span>
                    {profile.role === 'student' ? 'Level / Session' : 'Faculty'}
                  </span>
                  <strong>
                    {profile.role === 'student'
                      ? [profile.level, profile.admission_session]
                          .filter(Boolean)
                          .join(' · ') || 'Active cohort'
                      : profile.faculty || 'LASU Central'}
                  </strong>
                </div>
              </div>
            </section>
          </aside>
        </div>
      </main>
    </AppShell>
  );
}
