'use client';

import { useCallback, useEffect, useState } from 'react';
import { formatEntryMode, SECURITY_QUESTIONS } from '@/lib/academic';
import { createClient } from '@/lib/supabase/browser';
import type { NotificationItem, Profile } from '@/lib/types';
import { Icon } from './icons';

type ResetRequestItem = {
  id: string;
  user_id: string | null;
  account_type: 'student' | 'staff';
  identifier: string;
  note: string | null;
  created_at: string;
};

type ReassignStudentRow = {
  matric_no: string;
  full_name: string;
  programme: string;
  level: number;
  admission_session: string;
  current_advisor_name: string | null;
  current_advisor_staff_id: string | null;
};

type AdvisorOption = {
  staff_id: string;
  full_name: string;
  role: string;
  email: string | null;
  department: string | null;
  assigned_students: number;
};

export function ProfileView({
  profile,
  initialNotifications,
}: {
  profile: Profile;
  initialNotifications: NotificationItem[];
}) {
  const supabase = createClient();

  // Access Code state (moved from Dashboard)
  const [accessCode, setAccessCode] = useState(profile.access_code);
  const [customCode, setCustomCode] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [codeBusy, setCodeBusy] = useState(false);
  const [codeStatus, setCodeStatus] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Account Recovery Setup state (moved from Dashboard)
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

  // HOD / Admin Advisor Reassignment state
  const [reassignStudents, setReassignStudents] = useState<ReassignStudentRow[]>([]);
  const [advisorOptions, setAdvisorOptions] = useState<AdvisorOption[]>([]);
  const [reassignMode, setReassignMode] = useState<'student' | 'advisor_departure'>(
    'student'
  );
  const [selectedMatric, setSelectedMatric] = useState('');
  const [departingAdvisorStaffId, setDepartingAdvisorStaffId] = useState('');
  const [newAdvisorStaffId, setNewAdvisorStaffId] = useState('');
  const [reassignReason, setReassignReason] = useState('');
  const [reassignBusy, setReassignBusy] = useState(false);
  const [reassignStatus, setReassignStatus] = useState<{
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

  const loadReassignmentData = useCallback(async () => {
    if (profile.role !== 'hod' && profile.role !== 'admin') return;
    try {
      const res = await fetch('/api/advisers/reassign', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as {
        students?: ReassignStudentRow[];
        advisors?: AdvisorOption[];
      };
      const st = data.students ?? [];
      const adv = data.advisors ?? [];
      setReassignStudents(st);
      setAdvisorOptions(adv);
      if (st.length > 0 && !selectedMatric) setSelectedMatric(st[0].matric_no);
      if (adv.length > 0 && !newAdvisorStaffId) setNewAdvisorStaffId(adv[0].staff_id);
      if (adv.length > 1 && !departingAdvisorStaffId) {
        setDepartingAdvisorStaffId(adv[0].staff_id);
      }
    } catch {
      // Ignore transient load error
    }
  }, [profile.role, selectedMatric, newAdvisorStaffId, departingAdvisorStaffId]);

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
    loadReassignmentData();
    loadResetRequests();
  }, [loadReassignmentData, loadResetRequests]);

  async function updateAccessCode(useCustom: boolean) {
    setCodeStatus(null);
    setCodeBusy(true);
    try {
      const res = await fetch('/api/portal/profile/access-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(useCustom ? { customCode } : {}),
      });
      const data = (await res.json()) as { access_code?: string; error?: string };
      if (!res.ok || !data.access_code) {
        setCodeStatus({
          type: 'error',
          text: data.error || 'Could not update access code.',
        });
        return;
      }
      setAccessCode(data.access_code);
      setCustomCode('');
      setCodeStatus({
        type: 'success',
        text: `Access code updated to ${data.access_code}.`,
      });
    } finally {
      setCodeBusy(false);
    }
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

  async function submitReassignment(e: React.FormEvent) {
    e.preventDefault();
    setReassignStatus(null);
    setReassignBusy(true);
    try {
      const res = await fetch('/api/advisers/reassign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: reassignMode,
          matricNo: reassignMode === 'student' ? selectedMatric : undefined,
          fromAdvisorStaffId:
            reassignMode === 'advisor_departure'
              ? departingAdvisorStaffId
              : undefined,
          newAdvisorStaffId,
          reason: reassignReason.trim() || undefined,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        reassignedCount?: number;
        newAdvisorName?: string;
      };
      if (!res.ok) {
        setReassignStatus({
          type: 'error',
          text: data.error || 'Unable to complete advisor reassignment.',
        });
        return;
      }
      setReassignReason('');
      setReassignStatus({
        type: 'success',
        text: `Reassigned ${data.reassignedCount ?? 1} student(s) to ${data.newAdvisorName}. Previous chat archived (read-only), new chat created, and notifications sent.`,
      });
      loadReassignmentData();
    } finally {
      setReassignBusy(false);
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
            Manage your institutional details, personal access code, and
            account recovery setup.
          </p>
        </div>
      </header>

      <div className="profile-grid">
        {/* Institutional Identity (Directory User ID removed completely) */}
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
              ) : (
                <span className="field-hint">
                  No level advisor is assigned to your cohort yet.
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
                      key={`${c.programme}-${c.admission_session}-${c.level}`}
                      className="badge-chip"
                    >
                      {c.programme} · {c.level} Level ({c.admission_session}) ·{' '}
                      {c.student_count} student{c.student_count === 1 ? '' : 's'}
                    </span>
                  ))}
                </div>
              ) : (
                <span className="field-hint">
                  Students assigned directly or by cohort appear here.
                </span>
              )}
            </div>
          ) : null}
        </section>

        {/* Access Code (moved here from Dashboard) */}
        <section className="card panel" aria-labelledby="access-code-heading">
          <div className="panel-header">
            <div className="panel-title-wrap">
              <div className="panel-icon">
                <Icon name="shield" size={19} />
              </div>
              <div>
                <h2 className="panel-title" id="access-code-heading">
                  Access code
                </h2>
                <p className="panel-copy">
                  Your personal portal verification code for advisor and office
                  check-ins.
                </p>
              </div>
            </div>
          </div>

          <div className="access-code-banner">
            <div>
              <span>Current Access Code</span>
              <strong className="mono">{accessCode}</strong>
            </div>
            <div className="access-code-actions">
              <button
                type="button"
                className="ghost-button"
                onClick={() => {
                  navigator.clipboard?.writeText(accessCode);
                  setCopiedCode(true);
                  setTimeout(() => setCopiedCode(false), 2000);
                }}
              >
                <Icon name={copiedCode ? 'check' : 'copy'} size={14} />
                <span>{copiedCode ? 'Copied' : 'Copy'}</span>
              </button>
              <button
                type="button"
                className="secondary-button"
                disabled={codeBusy}
                onClick={() => updateAccessCode(false)}
              >
                <Icon name="refresh" size={14} />
                <span>Rotate</span>
              </button>
            </div>
          </div>

          <form
            className="message-form"
            style={{ marginTop: 14 }}
            onSubmit={(e) => {
              e.preventDefault();
              if (customCode.trim()) updateAccessCode(true);
            }}
          >
            <div className="field">
              <label htmlFor="custom-access-code">Set custom access code</label>
              <div className="access-code-input-row">
                <input
                  id="custom-access-code"
                  type="text"
                  className="mono"
                  minLength={6}
                  maxLength={24}
                  value={customCode}
                  onChange={(e) => setCustomCode(e.target.value.toUpperCase())}
                  placeholder="e.g. LASU-CSC2026"
                />
                <button
                  type="submit"
                  className="primary-button"
                  disabled={codeBusy || customCode.trim().length < 6}
                >
                  Save code
                </button>
              </div>
            </div>
          </form>

          {codeStatus ? (
            <div
              className={`notice ${codeStatus.type === 'error' ? 'error' : ''}`}
              role={codeStatus.type === 'error' ? 'alert' : 'status'}
            >
              <Icon
                name={codeStatus.type === 'error' ? 'alert' : 'checkCircle'}
                size={16}
              />
              <span>{codeStatus.text}</span>
            </div>
          ) : null}
        </section>

        {/* Account Recovery Setup (moved here from Dashboard) */}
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
        <section className="card panel" aria-labelledby="notifications-heading">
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
                  Advisor assignment updates and portal alerts.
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

        {/* HOD & Admin: Level Advisor Reassignment Flow */}
        {profile.role === 'hod' || profile.role === 'admin' ? (
          <section
            className="card panel profile-span-full"
            aria-labelledby="advisor-reassign-heading"
          >
            <div className="panel-header">
              <div className="panel-title-wrap">
                <div className="panel-icon">
                  <Icon name="users" size={19} />
                </div>
                <div>
                  <h2 className="panel-title" id="advisor-reassign-heading">
                    Level advisor reassignment
                  </h2>
                  <p className="panel-copy">
                    Change a student&apos;s level advisor or transfer an entire
                    departing advisor&apos;s caseload. Former chats are archived
                    read-only, new chats open automatically, and both parties
                    are notified.
                  </p>
                </div>
              </div>
            </div>

            <div className="segment" style={{ maxWidth: 420 }}>
              <button
                type="button"
                className={reassignMode === 'student' ? 'active' : ''}
                onClick={() => setReassignMode('student')}
              >
                Reassign student
              </button>
              <button
                type="button"
                className={reassignMode === 'advisor_departure' ? 'active' : ''}
                onClick={() => setReassignMode('advisor_departure')}
              >
                Advisor departing
              </button>
            </div>

            <form className="message-form" onSubmit={submitReassignment}>
              <div className="form-grid-2">
                {reassignMode === 'student' ? (
                  <div className="field">
                    <label htmlFor="reassign-student">Student</label>
                    <select
                      id="reassign-student"
                      value={selectedMatric}
                      onChange={(e) => setSelectedMatric(e.target.value)}
                    >
                      {reassignStudents.length === 0 ? (
                        <option value="">No departmental students found</option>
                      ) : (
                        reassignStudents.map((s) => (
                          <option key={s.matric_no} value={s.matric_no}>
                            {s.matric_no} · {s.full_name} (
                            {s.current_advisor_name
                              ? `Advisor: ${s.current_advisor_name}`
                              : 'Unassigned'}
                            )
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                ) : (
                  <div className="field">
                    <label htmlFor="departing-advisor">Departing advisor</label>
                    <select
                      id="departing-advisor"
                      value={departingAdvisorStaffId}
                      onChange={(e) => setDepartingAdvisorStaffId(e.target.value)}
                    >
                      {advisorOptions.map((a) => (
                        <option key={a.staff_id} value={a.staff_id}>
                          {a.full_name} ({a.staff_id}) · {a.assigned_students}{' '}
                          student(s)
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="field">
                  <label htmlFor="new-advisor">New level advisor</label>
                  <select
                    id="new-advisor"
                    value={newAdvisorStaffId}
                    onChange={(e) => setNewAdvisorStaffId(e.target.value)}
                  >
                    {advisorOptions.map((a) => (
                      <option key={a.staff_id} value={a.staff_id}>
                        {a.full_name} ({a.staff_id}) · {a.assigned_students}{' '}
                        student(s)
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="field">
                <label htmlFor="reassign-reason">Reason (optional)</label>
                <input
                  id="reassign-reason"
                  type="text"
                  value={reassignReason}
                  onChange={(e) => setReassignReason(e.target.value)}
                  placeholder={
                    reassignMode === 'advisor_departure'
                      ? 'e.g. Former advisor went on sabbatical'
                      : 'e.g. Cohort rebalancing by Head of Department'
                  }
                />
              </div>

              <div className="card-actions">
                <button
                  type="submit"
                  className="primary-button"
                  disabled={reassignBusy || advisorOptions.length === 0}
                >
                  <Icon name="refresh" size={15} />
                  <span>
                    {reassignBusy
                      ? 'Reassigning…'
                      : 'Apply advisor reassignment'}
                  </span>
                </button>
              </div>
            </form>

            {reassignStatus ? (
              <div
                className={`notice ${reassignStatus.type === 'error' ? 'error' : ''}`}
                role={reassignStatus.type === 'error' ? 'alert' : 'status'}
              >
                <Icon
                  name={reassignStatus.type === 'error' ? 'alert' : 'checkCircle'}
                  size={16}
                />
                <span>{reassignStatus.text}</span>
              </div>
            ) : null}
          </section>
        ) : null}

        {/* Admin: Password Reset Requests Queue (moved from Dashboard) */}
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
