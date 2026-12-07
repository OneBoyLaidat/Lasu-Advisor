'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { formatEntryMode, SECURITY_QUESTIONS } from '@/lib/academic';
import { createClient } from '@/lib/supabase/browser';
import type {
  CohortAdvisorOption,
  CohortLevelRow,
  CoverageClassRow,
  CoverageLecturerRow,
  HodLecturerPerformanceRow,
  NotificationItem,
  Profile,
} from '@/lib/types';
import { HodCohortManager } from './hod-cohort-manager';
import { Icon } from './icons';

type ResetRequestItem = {
  id: string;
  user_id: string | null;
  account_type: 'student' | 'staff';
  identifier: string;
  note: string | null;
  created_at: string;
};

export function ProfileView({
  profile,
  initialNotifications,
  initialHodCohorts,
}: {
  profile: Profile;
  initialNotifications: NotificationItem[];
  initialHodCohorts?: {
    levels: CohortLevelRow[];
    advisors: CohortAdvisorOption[];
    classCoverage?: CoverageClassRow[];
    lecturerRoster?: CoverageLecturerRow[];
    lecturerPerformance?: HodLecturerPerformanceRow[];
  } | null;
}) {
  const supabase = createClient();

  // Account Recovery Setup state
  const [secQuestion, setSecQuestion] = useState<string>(SECURITY_QUESTIONS[0]);
  const [secAnswer, setSecAnswer] = useState('');
  const [secBusy, setSecBusy] = useState(false);
  const [secStatus, setSecStatus] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Notifications state
  const [notifications, setNotifications] =
    useState<NotificationItem[]>(initialNotifications);

  // Admin password reset queue state
  const [resetRequests, setResetRequests] = useState<ResetRequestItem[]>([]);
  const [tempPasswords, setTempPasswords] = useState<Record<string, string>>({});
  const [adminStatus, setAdminStatus] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const loadResetRequests = useCallback(async () => {
    if (profile.role !== 'admin') return;
    try {
      const res = await fetch('/api/admin/reset-password');
      if (!res.ok) return;
      const data = (await res.json()) as { requests?: ResetRequestItem[] };
      setResetRequests(data.requests ?? []);
    } catch {
      // Ignore transient error
    }
  }, [profile.role]);

  useEffect(() => {
    loadResetRequests();
  }, [loadResetRequests]);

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

  async function markAllNotificationsRead() {
    const now = new Date().toISOString();
    setNotifications((prev) => prev.map((n) => ({ ...n, read_at: n.read_at ?? now })));
    await fetch('/api/portal/notifications', { method: 'PATCH' });
  }

  const identifierLabel =
    profile.role === 'student'
      ? profile.matric_no || 'Matric pending'
      : profile.staff_id || profile.email || 'Staff ID';

  return (
    <main className="page">
      <header className="dash-header">
        <div className="dash-title-group">
          <span className="eyebrow">
            <Icon name="settings" size={13} />
            <span>ACCOUNT &amp; SECURITY SETTINGS</span>
          </span>
          <h1 className="dash-title">Profile &amp; settings</h1>
          <p className="dash-subtitle">
            Manage your institutional details, notifications, and account
            recovery setup.
          </p>
        </div>
      </header>

      <div className="profile-grid">
        {/* Institutional Identity */}
        <section className="card panel" aria-labelledby="profile-details-heading">
          <div className="panel-header">
            <div className="panel-title-wrap">
              <div className="panel-icon">
                <Icon name="user" size={19} />
              </div>
              <div>
                <h2 className="panel-title" id="profile-details-heading">
                  Institutional profile
                </h2>
                <p className="panel-copy">
                  Verified academic role and departmental placement.
                </p>
              </div>
            </div>
          </div>

          <div className="info-grid" style={{ marginTop: 0, paddingTop: 0, borderTop: 0 }}>
            <div className="info-tile">
              <span>Full Name</span>
              <strong>{profile.full_name}</strong>
            </div>
            <div className="info-tile">
              <span>Role</span>
              <strong style={{ textTransform: 'capitalize' }}>
                {profile.role === 'lecturer' ? 'Level Advisor' : profile.role}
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
              <span>Faculty</span>
              <strong>{profile.faculty || 'LASU Central'}</strong>
            </div>
            {profile.role === 'student' ? (
              <>
                <div className="info-tile">
                  <span>Level / Session</span>
                  <strong>
                    {[profile.level, profile.admission_session]
                      .filter(Boolean)
                      .join(' · ') || 'Active cohort'}
                  </strong>
                </div>
                <div className="info-tile" style={{ gridColumn: 'span 2' }}>
                  <span>Entry Mode</span>
                  <strong>{formatEntryMode(profile.entry_mode)}</strong>
                </div>
              </>
            ) : (
              <div className="info-tile">
                <span>Staff Email</span>
                <strong>{profile.email || '—'}</strong>
              </div>
            )}
          </div>

          {profile.role === 'student' ? (
            <div className="advisor-profile-box">
              <div className="advisor-profile-label">Assigned Level Advisor</div>
              {profile.assigned_advisor ? (
                <Link
                  href={
                    profile.assigned_advisor.id
                      ? `/dashboard/messages?chatWith=${encodeURIComponent(
                          profile.assigned_advisor.id
                        )}`
                      : '/dashboard/messages'
                  }
                  className="advisor-profile-link"
                >
                  <div className="advisor-profile-meta">
                    <strong>{profile.assigned_advisor.name}</strong>
                    <span>
                      {[
                        profile.assigned_advisor.role_label,
                        profile.assigned_advisor.staff_id,
                        profile.assigned_advisor.department,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </div>
                  <span className="advisor-card-cta">
                    <Icon name="message" size={15} />
                    <span>Message advisor</span>
                  </span>
                </Link>
              ) : (
                <span className="field-hint">
                  No level advisor is assigned to your cohort yet. Your Head of
                  Department assigns one advisor per level.
                </span>
              )}
            </div>
          ) : null}

          {profile.role === 'lecturer' ? (
            <div className="advisor-profile-box">
              <div className="advisor-profile-label">
                Assigned Advising Load ({profile.assigned_students_count ?? 0} students)
              </div>
              {profile.assigned_cohorts && profile.assigned_cohorts.length > 0 ? (
                <div className="cohort-pill-list">
                  {profile.assigned_cohorts.map((c) => (
                    <span
                      key={`${c.level}-${c.admission_session}`}
                      className="badge-chip"
                    >
                      {c.level} Level ({c.admission_session}) · {c.student_count}{' '}
                      student{c.student_count === 1 ? '' : 's'}
                    </span>
                  ))}
                </div>
              ) : (
                <span className="field-hint">
                  Level cohorts assigned by your Head of Department appear here.
                </span>
              )}
            </div>
          ) : null}
        </section>

        {/* Account Recovery Setup */}
        <section className="card panel" aria-labelledby="recovery-setup-heading">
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
              <label htmlFor="profile-sec-question">Security question</label>
              <select
                id="profile-sec-question"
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
              <label htmlFor="profile-sec-answer">Security answer</label>
              <input
                id="profile-sec-answer"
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

        {/* In-App Notifications */}
        <section className="card panel profile-span-full" aria-labelledby="notifications-heading">
          <div className="panel-header">
            <div className="panel-title-wrap">
              <div className="panel-icon">
                <Icon name="bell" size={19} />
              </div>
              <div>
                <h2 className="panel-title" id="notifications-heading">
                  Notifications
                </h2>
                <p className="panel-copy">
                  Advisor cohort updates, advising meetings, and portal alerts.
                </p>
              </div>
            </div>
            {notifications.some((n) => !n.read_at) ? (
              <button
                type="button"
                className="ghost-button"
                onClick={markAllNotificationsRead}
              >
                Mark all read
              </button>
            ) : null}
          </div>

          {notifications.length === 0 ? (
            <div className="empty-state">
              <Icon name="bell" size={20} />
              <span>No notifications yet.</span>
            </div>
          ) : (
            <div className="notif-list-panel">
              {notifications.map((item) => (
                <article
                  key={item.id}
                  className={`notif-card ${!item.read_at ? 'is-unread' : ''}`}
                >
                  <div className="notif-item-top">
                    <strong>{item.title}</strong>
                    <time dateTime={item.created_at}>
                      {new Date(item.created_at).toLocaleString()}
                    </time>
                  </div>
                  <p>{item.body}</p>
                </article>
              ))}
            </div>
          )}
        </section>

        {/* HOD Exclusive: Department Level Cohort Assignment */}
        {profile.role === 'hod' ? (
          <HodCohortManager
            departmentName={profile.department}
            initialLevels={initialHodCohorts?.levels}
            initialAdvisors={initialHodCohorts?.advisors}
            initialClassCoverage={initialHodCohorts?.classCoverage}
            initialLecturerRoster={initialHodCohorts?.lecturerRoster}
            initialLecturerPerformance={initialHodCohorts?.lecturerPerformance}
          />
        ) : null}

        {/* Admin: Password Reset Requests Queue */}
        {profile.role === 'admin' ? (
          <section
            className="card panel profile-span-full"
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
                    Fulfill pending non-email password recovery requests from
                    students or staff.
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
      </div>
    </main>
  );
}
