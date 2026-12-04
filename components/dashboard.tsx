'use client';

import { useCallback, useEffect, useState } from 'react';
import { formatEntryMode, SECURITY_QUESTIONS } from '@/lib/academic';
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
      'Provision staff accounts, resolve non-email password resets, and audit system events.',
    points: [
      'Create confirmed staff accounts for lecturers, HODs, and Deans.',
      'Review and fulfill student/staff password reset requests securely.',
      'Audit verification events and communicate across all institutional roles.',
    ],
  },
};

type DashboardSummary = {
  academic_records?: number;
  unread_messages?: number;
  at_risk_students?: number;
};

type ResetRequestItem = {
  id: string;
  user_id: string | null;
  account_type: 'student' | 'staff';
  identifier: string;
  note: string | null;
  created_at: string;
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
  const [copiedId, setCopiedId] = useState(false);

  // Security Question update state
  const [secQuestion, setSecQuestion] = useState<string>(SECURITY_QUESTIONS[0]);
  const [secAnswer, setSecAnswer] = useState('');
  const [secBusy, setSecBusy] = useState(false);
  const [secStatus, setSecStatus] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Admin password reset queue state
  const [resetRequests, setResetRequests] = useState<ResetRequestItem[]>([]);
  const [tempPasswords, setTempPasswords] = useState<Record<string, string>>({});
  const [adminStatus, setAdminStatus] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const supabase = createClient();

  const loadResetRequests = useCallback(async () => {
    if (profile.role !== 'admin') return;
    try {
      const res = await fetch('/api/admin/reset-password');
      if (!res.ok) return;
      const data = (await res.json()) as { requests?: ResetRequestItem[] };
      setResetRequests(data.requests ?? []);
    } catch {
      // Ignore transient fetch issues if admin reset service is unconfigured.
    }
  }, [profile.role]);

  useEffect(() => {
    supabase.rpc('dashboard_summary').then(({ data, error }) => {
      if (!error && data && typeof data === 'object') {
        setMetrics(data as DashboardSummary);
      }
    });
    loadResetRequests();
  }, [supabase, loadResetRequests]);

  async function handleSignOut() {
    setSigningOut(true);
    await supabase.auth.signOut();
    location.assign('/');
  }

  async function saveSecurityQuestion(e: React.FormEvent) {
    e.preventDefault();
    setSecStatus(null);
    setSecBusy(true);
    try {
      const { error } = await supabase.rpc('set_security_question', {
        question: secQuestion,
        answer: secAnswer.trim(),
      });
      if (error) {
        setSecStatus({ type: 'error', text: error.message });
      } else {
        setSecAnswer('');
        setSecStatus({
          type: 'success',
          text: 'Recovery security question updated.',
        });
      }
    } finally {
      setSecBusy(false);
    }
  }

  async function handleAdminReset(
    reqItem: ResetRequestItem,
    action: 'complete' | 'dismiss'
  ) {
    setAdminStatus(null);
    const newPassword = tempPasswords[reqItem.id] || '';
    if (action === 'complete' && newPassword.length < 8) {
      setAdminStatus({
        type: 'error',
        text: 'Enter a temporary password of at least 8 characters.',
      });
      return;
    }

    const res = await fetch('/api/admin/reset-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requestId: reqItem.id,
        userId: reqItem.user_id ?? undefined,
        accountType: reqItem.account_type,
        identifier: reqItem.identifier,
        newPassword,
        action,
      }),
    });

    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setAdminStatus({
        type: 'error',
        text: data.error || 'Could not process reset request.',
      });
      return;
    }

    setAdminStatus({
      type: 'success',
      text:
        action === 'complete'
          ? `Password reset completed for ${reqItem.identifier}.`
          : `Dismissed request for ${reqItem.identifier}.`,
    });
    loadResetRequests();
  }

  const navItems: NavItem[] = [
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

            {profile.role === 'admin' ? (
              <section
                className="card panel"
                aria-labelledby="admin-resets-heading"
              >
                <div className="panel-header">
                  <div className="panel-title-wrap">
                    <div className="panel-icon">
                      <Icon name="lock" size={19} />
                    </div>
                    <div>
                      <h2 className="panel-title" id="admin-resets-heading">
                        Password reset requests
                      </h2>
                      <p className="panel-copy">
                        Fulfill pending non-email password recovery requests from students or staff.
                      </p>
                    </div>
                  </div>
                  <span className="badge-chip">{resetRequests.length} pending</span>
                </div>

                {adminStatus ? (
                  <div
                    className={`notice ${adminStatus.type === 'error' ? 'error' : ''}`}
                    role={adminStatus.type === 'error' ? 'alert' : 'status'}
                    style={{ marginBottom: 14, marginTop: 0 }}
                  >
                    <Icon
                      name={adminStatus.type === 'error' ? 'alert' : 'checkCircle'}
                      size={16}
                    />
                    <span>{adminStatus.text}</span>
                  </div>
                ) : null}

                {resetRequests.length === 0 ? (
                  <div className="empty-state">
                    <Icon name="checkCircle" size={20} />
                    <span>No pending password reset requests.</span>
                  </div>
                ) : (
                  <div className="reset-request-list">
                    {resetRequests.map((reqItem) => (
                      <article className="reset-request-item" key={reqItem.id}>
                        <div className="reset-request-top">
                          <strong className="mono">{reqItem.identifier}</strong>
                          <span className="badge-chip">
                            {reqItem.account_type} ·{' '}
                            {new Date(reqItem.created_at).toLocaleDateString()}
                          </span>
                        </div>
                        {reqItem.note ? (
                          <p className="message-body">{reqItem.note}</p>
                        ) : null}
                        <div className="reset-request-actions">
                          <input
                            type="text"
                            placeholder="Temporary password (min 8 chars)"
                            value={tempPasswords[reqItem.id] || ''}
                            onChange={(e) =>
                              setTempPasswords((prev) => ({
                                ...prev,
                                [reqItem.id]: e.target.value,
                              }))
                            }
                          />
                          <button
                            type="button"
                            className="primary-button"
                            onClick={() => handleAdminReset(reqItem, 'complete')}
                          >
                            Set password
                          </button>
                          <button
                            type="button"
                            className="secondary-button"
                            onClick={() => handleAdminReset(reqItem, 'dismiss')}
                          >
                            Dismiss
                          </button>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>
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
                {profile.role === 'student' ? (
                  <div className="info-tile" style={{ gridColumn: 'span 2' }}>
                    <span>Entry Mode</span>
                    <strong>{formatEntryMode(profile.entry_mode)}</strong>
                  </div>
                ) : null}
                <div className="info-tile" style={{ gridColumn: 'span 2' }}>
                  <span>Directory User ID</span>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    <strong className="mono" style={{ fontSize: 11.5 }}>
                      {profile.id}
                    </strong>
                    <button
                      type="button"
                      className="ghost-button"
                      onClick={() => {
                        navigator.clipboard?.writeText(profile.id);
                        setCopiedId(true);
                        setTimeout(() => setCopiedId(false), 2000);
                      }}
                    >
                      <Icon name={copiedId ? 'check' : 'copy'} size={14} />
                      <span>{copiedId ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                </div>
              </div>
            </section>

            <section
              className="card panel"
              aria-labelledby="recovery-setup-heading"
            >
              <div className="panel-header">
                <div className="panel-title-wrap">
                  <div className="panel-icon">
                    <Icon name="lock" size={19} />
                  </div>
                  <div>
                    <h2 className="panel-title" id="recovery-setup-heading">
                      Account recovery setup
                    </h2>
                    <p className="panel-copy">
                      Configure a security question for email-free password recovery.
                    </p>
                  </div>
                </div>
              </div>

              <form className="message-form" onSubmit={saveSecurityQuestion}>
                <div className="field">
                  <label htmlFor="dash-sec-question">Security question</label>
                  <select
                    id="dash-sec-question"
                    value={secQuestion}
                    onChange={(e) => setSecQuestion(e.target.value)}
                  >
                    {SECURITY_QUESTIONS.map((q) => (
                      <option key={q} value={q}>
                        {q}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label htmlFor="dash-sec-answer">Security answer</label>
                  <input
                    id="dash-sec-answer"
                    type="text"
                    required
                    minLength={2}
                    value={secAnswer}
                    onChange={(e) => setSecAnswer(e.target.value)}
                    placeholder="Enter new security answer"
                    autoComplete="off"
                  />
                </div>

                <div className="card-actions">
                  <button
                    type="submit"
                    className="secondary-button"
                    disabled={secBusy}
                  >
                    <Icon name="shield" size={15} />
                    <span>{secBusy ? 'Saving…' : 'Save security question'}</span>
                  </button>
                </div>
              </form>

              {secStatus ? (
                <div
                  className={`notice ${secStatus.type === 'error' ? 'error' : ''}`}
                  role={secStatus.type === 'error' ? 'alert' : 'status'}
                >
                  <Icon
                    name={secStatus.type === 'error' ? 'alert' : 'checkCircle'}
                    size={16}
                  />
                  <span>{secStatus.text}</span>
                </div>
              ) : null}
            </section>
          </aside>
        </div>
      </main>
    </AppShell>
  );
}
