'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/browser';
import type {
  AdvisingMeeting,
  AdvisingStudentOption,
  AtRiskStudentAlert,
  CohortAdvisorOption,
  CohortLevelRow,
  CohortStudentResultSummary,
  KpiCard,
  MeetingMode,
  MeetingStatus,
  Profile,
  Role,
  SemesterBreakdown,
  StudentAcademicOverview,
} from '@/lib/types';
import { BrandLogoMark } from './brand';
import { HodCohortManager } from './hod-cohort-manager';
import { Icon } from './icons';

const ROLE_TITLES: Record<Role, string> = {
  student: 'Student dashboard',
  lecturer: 'Level advisor dashboard',
  hod: 'Departmental dashboard',
  dean: 'Faculty dashboard',
  admin: 'Administrator dashboard',
};

function getInitials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

function getDefaultSlotValue(): string {
  const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
  d.setMinutes(0, 0, 0);
  if (d.getHours() < 9 || d.getHours() > 16) d.setHours(10);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function formatMeetingWhen(iso: string) {
  const date = new Date(iso);
  return date.toLocaleString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDeltaLabel(delta: number | null) {
  if (delta === null) return null;
  if (delta > 0) return `↑ +${delta.toFixed(2)}`;
  if (delta < 0) return `↓ ${delta.toFixed(2)}`;
  return '→ 0.00';
}

function ExpandableSemesterCard({
  sem,
  expanded,
  onToggle,
}: {
  sem: SemesterBreakdown;
  expanded: boolean;
  onToggle: () => void;
}) {
  const deltaText = formatDeltaLabel(sem.gpa_delta);
  return (
    <div className={`dash-sem-item ${expanded ? 'is-expanded' : ''}`}>
      <button
        type="button"
        className="dash-sem-trigger"
        aria-expanded={expanded}
        onClick={onToggle}
      >
        <div className="dash-sem-left">
          <div className="dash-sem-title-row">
            <strong>{sem.label}</strong>
            {deltaText ? (
              <span
                className={`dash-delta-tag ${
                  (sem.gpa_delta ?? 0) > 0
                    ? 'is-up'
                    : (sem.gpa_delta ?? 0) < 0
                      ? 'is-down'
                      : 'is-flat'
                }`}
              >
                {deltaText}
              </span>
            ) : null}
          </div>
          <span className="dash-sem-meta">
            {sem.courses_passed} passed · {sem.carryovers} carryover
            {sem.carryovers === 1 ? '' : 's'} · {sem.passed_units}/
            {sem.total_units} credits earned
          </span>
        </div>

        <div className="dash-sem-right">
          <span className="dash-sem-gpa mono">GPA {sem.gpa.toFixed(2)}</span>
          <span className={`dash-sem-chevron ${expanded ? 'is-open' : ''}`}>
            <Icon name="chevron" size={16} />
          </span>
        </div>
      </button>

      {expanded ? (
        <div className="dash-sem-body">
          <div className="results-table-wrap">
            <table className="results-table dash-compact-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Course Title</th>
                  <th className="num-col">Units</th>
                  <th className="num-col">Score</th>
                  <th>Grade</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {sem.courses.map((course) => (
                  <tr key={course.id}>
                    <td className="mono">
                      <strong>{course.course_code}</strong>
                    </td>
                    <td>{course.course_title}</td>
                    <td className="mono num-col">{course.units}</td>
                    <td className="mono num-col">{course.score}</td>
                    <td>
                      <span className={`grade-badge grade-${course.grade}`}>
                        {course.grade}
                      </span>
                    </td>
                    <td>
                      <span
                        className={`status-pill ${
                          course.passed ? 'is-passed' : 'is-carryover'
                        }`}
                      >
                        {course.passed ? 'Passed' : 'Carryover'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function DashboardView({
  profile,
  kpis,
  studentOverview,
  atRiskStudents,
  cohortResults,
  initialMeetings,
  advisingStudents,
  hodCohorts,
  initialScheduleWith,
}: {
  profile: Profile;
  kpis: KpiCard[];
  studentOverview: StudentAcademicOverview | null;
  atRiskStudents: AtRiskStudentAlert[];
  cohortResults: CohortStudentResultSummary[];
  initialMeetings: AdvisingMeeting[];
  advisingStudents: AdvisingStudentOption[];
  hodCohorts?: {
    levels: CohortLevelRow[];
    advisors: CohortAdvisorOption[];
  } | null;
  initialScheduleWith: string | null;
}) {
  const identifierLabel =
    profile.role === 'student'
      ? profile.matric_no || 'Matric pending'
      : profile.staff_id || profile.email || 'Staff ID';

  // Expandable semester breakdown state (auto-open latest semester for immediate visibility)
  const [expandedSemKeys, setExpandedSemKeys] = useState<string[]>(() => {
    if (profile.role === 'student' && studentOverview?.semesters[0]) {
      return [studentOverview.semesters[0].key];
    }
    const firstCohortWithSem = cohortResults.find((s) => s.semesters.length > 0);
    if (firstCohortWithSem?.semesters[0]) {
      return [`${firstCohortWithSem.user_id}:${firstCohortWithSem.semesters[0].key}`];
    }
    return [];
  });
  const [cohortSearch, setCohortSearch] = useState('');

  // Advising meetings state
  const [meetings, setMeetings] = useState<AdvisingMeeting[]>(initialMeetings);
  const [meetingTab, setMeetingTab] = useState<'upcoming' | 'pending' | 'past'>('upcoming');
  const [bookingOpen, setBookingOpen] = useState(Boolean(initialScheduleWith));
  const [selectedStudentId, setSelectedStudentId] = useState<string>(() => {
    if (
      initialScheduleWith &&
      advisingStudents.some((s) => s.user_id === initialScheduleWith)
    ) {
      return initialScheduleWith;
    }
    return advisingStudents[0]?.user_id ?? '';
  });
  const [meetingTitle, setMeetingTitle] = useState('Academic Standing & Course Review');
  const [meetingMode, setMeetingMode] = useState<MeetingMode>('in_person');
  const [meetingLocation, setMeetingLocation] = useState('');
  const [meetingDate, setMeetingDate] = useState<string>(getDefaultSlotValue);
  const [meetingDuration, setMeetingDuration] = useState<number>(30);
  const [meetingAgenda, setMeetingAgenda] = useState('');
  const [submittingMeeting, setSubmittingMeeting] = useState(false);
  const [updatingMeetingId, setUpdatingMeetingId] = useState<string | null>(null);
  const [rescheduleId, setRescheduleId] = useState<string | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState<string>(getDefaultSlotValue);
  const [rescheduleNote, setRescheduleNote] = useState('');
  const [meetingMessage, setMeetingMessage] = useState<{
    type: 'ok' | 'error';
    text: string;
  } | null>(null);

  const meetingsSectionRef = useRef<HTMLElement | null>(null);
  const topicInputRef = useRef<HTMLInputElement | null>(null);
  const supabase = useMemo(() => createClient(), []);

  const refreshMeetings = useCallback(async () => {
    try {
      const res = await fetch('/api/portal/meetings', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as { meetings?: AdvisingMeeting[] };
      if (data.meetings) setMeetings(data.meetings);
    } catch {
      // Ignore transient refresh failures
    }
  }, []);

  useEffect(() => {
    const channel = supabase
      .channel('dashboard-meetings-sync')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'advising_meetings' },
        () => {
          refreshMeetings();
        }
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [supabase, refreshMeetings]);

  function toggleSemesterKey(key: string) {
    setExpandedSemKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  }

  function focusScheduler(studentUserId?: string) {
    if (studentUserId) {
      setSelectedStudentId(studentUserId);
    }
    setBookingOpen(true);
    setMeetingMessage(null);
    meetingsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setTimeout(() => {
      topicInputRef.current?.focus();
    }, 260);
  }

  async function handleBookMeeting(e: React.FormEvent) {
    e.preventDefault();
    if (submittingMeeting) return;
    setMeetingMessage(null);
    setSubmittingMeeting(true);

    try {
      const res = await fetch('/api/portal/meetings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentId: profile.role === 'student' ? undefined : selectedStudentId,
          title: meetingTitle,
          agenda: meetingAgenda,
          meetingMode,
          locationOrLink: meetingLocation,
          scheduledFor: new Date(meetingDate).toISOString(),
          durationMinutes: meetingDuration,
        }),
      });

      const payload = (await res.json()) as {
        error?: string;
        meetings?: AdvisingMeeting[];
      };

      if (!res.ok || !payload.meetings) {
        setMeetingMessage({
          type: 'error',
          text: payload.error || 'Unable to schedule meeting.',
        });
        return;
      }

      setMeetings(payload.meetings);
      setMeetingAgenda('');
      setMeetingLocation('');
      setBookingOpen(false);
      setMeetingTab(profile.role === 'student' ? 'pending' : 'upcoming');
      setMeetingMessage({
        type: 'ok',
        text:
          profile.role === 'student'
            ? 'Meeting request sent to your level advisor.'
            : 'Advising meeting scheduled and student notified.',
      });
    } finally {
      setSubmittingMeeting(false);
    }
  }

  async function handleMeetingAction(
    meetingId: string,
    status: MeetingStatus,
    extra?: { scheduledFor?: string; responseNote?: string }
  ) {
    setUpdatingMeetingId(meetingId);
    setMeetingMessage(null);
    try {
      const res = await fetch('/api/portal/meetings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          meetingId,
          status,
          scheduledFor: extra?.scheduledFor,
          responseNote: extra?.responseNote,
        }),
      });
      const payload = (await res.json()) as {
        error?: string;
        meetings?: AdvisingMeeting[];
      };
      if (!res.ok || !payload.meetings) {
        setMeetingMessage({
          type: 'error',
          text: payload.error || 'Unable to update meeting.',
        });
        return;
      }
      setMeetings(payload.meetings);
      setRescheduleId(null);
      setRescheduleNote('');
    } finally {
      setUpdatingMeetingId(null);
    }
  }

  const filteredMeetings = useMemo(() => {
    if (meetingTab === 'pending') {
      return meetings.filter(
        (m) => m.status === 'requested' || m.status === 'rescheduled'
      );
    }
    if (meetingTab === 'past') {
      return meetings.filter(
        (m) => m.status === 'completed' || m.status === 'cancelled'
      );
    }
    return meetings.filter(
      (m) =>
        m.status === 'confirmed' ||
        m.status === 'requested' ||
        m.status === 'rescheduled'
    );
  }, [meetings, meetingTab]);

  const filteredCohortResults = useMemo(() => {
    const q = cohortSearch.trim().toLowerCase();
    const list = !q
      ? cohortResults
      : cohortResults.filter(
          (s) =>
            s.full_name.toLowerCase().includes(q) ||
            s.matric_no.toLowerCase().includes(q) ||
            s.programme.toLowerCase().includes(q)
        );
    return list;
  }, [cohortResults, cohortSearch]);

  const isAcademicStaff =
    profile.role === 'lecturer' ||
    profile.role === 'hod' ||
    profile.role === 'dean';

  const canBookMeeting =
    profile.role === 'student' ||
    (isAcademicStaff && advisingStudents.length > 0);

  return (
    <main className="page">
      <header className="dash-header">
        <div className="dash-header-brand">
          <BrandLogoMark size={52} className="dash-header-mark" />
          <div className="dash-title-group">
            <span className="eyebrow">
              <Icon name="layers" size={13} />
              <span>{profile.role.toUpperCase()} · OVERVIEW</span>
            </span>
            <h1 className="dash-title">{ROLE_TITLES[profile.role]}</h1>
            <p className="dash-subtitle">
              {profile.full_name} ·{' '}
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

      {/* 3 Role KPI Cards */}
      <section className="kpi-only-grid" aria-label="Role key performance indicators">
        {kpis.map((kpi) => (
          <article
            className={`card metric-card kpi-card-${kpi.tone ?? 'default'}`}
            key={kpi.label}
          >
            <div className="metric-top">
              <span className="metric-label">{kpi.label}</span>
              <span className="metric-icon">
                <Icon name={kpi.icon} size={18} />
              </span>
            </div>

            <div className="metric-value-row">
              <strong className="metric-value">{String(kpi.value)}</strong>
              {kpi.badge ? (
                <span className={`kpi-class-badge tone-${kpi.tone ?? 'default'}`}>
                  {kpi.badge}
                </span>
              ) : null}
            </div>

            {kpi.delta ? (
              <div className={`metric-delta is-${kpi.deltaTone ?? 'flat'}`}>
                {kpi.deltaTone === 'up' ? (
                  <Icon name="trendingUp" size={14} />
                ) : kpi.deltaTone === 'down' ? (
                  <Icon name="trendingDown" size={14} />
                ) : null}
                <span className="mono">{kpi.delta}</span>
              </div>
            ) : null}

            <span className="metric-note">{kpi.note}</span>
          </article>
        ))}
      </section>

      {/* Classification Warning Banner — Student (< 2.40 CGPA / Below Second Class Lower) */}
      {profile.role === 'student' && studentOverview?.is_at_risk ? (
        <section
          className="risk-alert-banner is-danger"
          role="alert"
          aria-labelledby="student-risk-heading"
        >
          <div className="risk-alert-content">
            <div className="risk-alert-icon">
              <Icon name="alert" size={20} />
            </div>
            <div>
              <h2 id="student-risk-heading">
                Academic standing alert: {studentOverview.degree_class} (
                <span className="mono">{studentOverview.cgpa?.toFixed(2)}</span> CGPA)
              </h2>
              <p>
                Your cumulative GPA is currently below the{' '}
                <strong>Second Class Lower (2.40)</strong> threshold. Schedule a session
                with your level advisor to plan carryover retakes and credit load recovery.
              </p>
            </div>
          </div>
          <div className="risk-alert-actions">
            <button
              type="button"
              className="primary-button"
              onClick={() => focusScheduler()}
            >
              <Icon name="calendar" size={15} />
              <span>Schedule meeting</span>
            </button>
            <Link href="/dashboard/results" className="ghost-button">
              <span>Inspect results</span>
            </Link>
          </div>
        </section>
      ) : null}

      {/* Classification Warning Panel — Lecturer / HOD / Dean when assigned students < 2.40 */}
      {isAcademicStaff && atRiskStudents.length > 0 ? (
        <section
          className="card panel risk-cohort-panel"
          role="region"
          aria-labelledby="cohort-risk-heading"
        >
          <div className="panel-header">
            <div className="panel-title-wrap">
              <div className="panel-icon is-danger">
                <Icon name="alert" size={18} />
              </div>
              <div>
                <h2 className="panel-title" id="cohort-risk-heading">
                  At-risk students below Second Class Lower (&lt; 2.40 CGPA)
                </h2>
                <p className="panel-copy">
                  {atRiskStudents.length} assigned student
                  {atRiskStudents.length === 1 ? '' : 's'} currently in Third Class or
                  Pass standing requiring immediate advising intervention.
                </p>
              </div>
            </div>
            <span className="status-pill is-carryover">
              {atRiskStudents.length} flagged
            </span>
          </div>

          <div className="risk-student-list">
            {atRiskStudents.map((st) => (
              <div key={st.user_id} className="risk-student-row">
                <div className="risk-student-info">
                  <div className="risk-student-top">
                    <strong>{st.full_name}</strong>
                    <span className="mono">{st.matric_no}</span>
                    <span className="status-pill is-carryover">{st.degree_class}</span>
                  </div>
                  <span className="risk-student-meta">
                    {st.level} Level · {st.programme} · CGPA{' '}
                    <strong className="mono">{st.cgpa.toFixed(2)}</strong>
                    {st.cgpa_delta !== null
                      ? ` (${formatDeltaLabel(st.cgpa_delta)})`
                      : ''}{' '}
                    · {st.carryovers} carryover{st.carryovers === 1 ? '' : 's'}
                  </span>
                </div>

                <div className="risk-student-actions">
                  <Link href="/dashboard/messages" className="ghost-button">
                    <Icon name="message" size={14} />
                    <span>Message</span>
                  </Link>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => focusScheduler(st.user_id)}
                  >
                    <Icon name="calendar" size={14} />
                    <span>Schedule meeting</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : profile.role === 'lecturer' && cohortResults.some((s) => s.cgpa !== null) ? (
        <section className="risk-alert-banner is-nominal" role="status">
          <div className="risk-alert-content">
            <div className="risk-alert-icon is-brand">
              <Icon name="checkCircle" size={18} />
            </div>
            <div>
              <h2>Cohort standing nominal</h2>
              <p>
                All graded students in your advising scope are currently at Second Class
                Lower (2.40 CGPA) or above.
              </p>
            </div>
          </div>
        </section>
      ) : null}

      {/* HOD Exclusive: Level Cohort Assignment Console */}
      {profile.role === 'hod' ? (
        <div style={{ marginTop: 20 }}>
          <HodCohortManager
            departmentName={profile.department}
            initialLevels={hodCohorts?.levels}
            initialAdvisors={hodCohorts?.advisors}
          />
        </div>
      ) : null}

      {/* Admin Workspace: Staff Management & Password Recovery (No access to student results) */}
      {profile.role === 'admin' ? (
        <section className="dash-workspace-grid" aria-label="Administrator operations">
          <article className="card panel">
            <div className="panel-header">
              <div className="panel-title-wrap">
                <div className="panel-icon">
                  <Icon name="users" size={18} />
                </div>
                <div>
                  <h2 className="panel-title">Staff account management</h2>
                  <p className="panel-copy">
                    Create new Lecturer, HOD, Dean, and Admin accounts and assign
                    their faculties and departments directly on Supabase.
                  </p>
                </div>
              </div>
            </div>
            <div className="card-actions">
              <Link href="/dashboard/staff" className="primary-button">
                <Icon name="users" size={15} />
                <span>Open staff console</span>
              </Link>
            </div>
          </article>

          <article className="card panel">
            <div className="panel-header">
              <div className="panel-title-wrap">
                <div className="panel-icon">
                  <Icon name="lock" size={18} />
                </div>
                <div>
                  <h2 className="panel-title">Password recovery queue</h2>
                  <p className="panel-copy">
                    Process non-email password reset requests submitted by students
                    and staff members.
                  </p>
                </div>
              </div>
            </div>
            <div className="card-actions">
              <Link
                href="/dashboard/profile#admin-resets-heading"
                className="secondary-button"
              >
                <Icon name="settings" size={15} />
                <span>Review reset requests</span>
              </Link>
            </div>
          </article>
        </section>
      ) : (
      /* Main Workspace for Academic Roles & Students */
      <section className="dash-workspace-grid">
        {/* Left: Uploaded Results Breakdown */}
        <article className="card panel dash-results-panel">
          <div className="panel-header">
            <div className="panel-title-wrap">
              <div className="panel-icon">
                <Icon name="fileText" size={18} />
              </div>
              <div>
                <h2 className="panel-title">
                  {profile.role === 'student'
                    ? 'Uploaded results breakdown'
                    : 'Cohort uploaded results'}
                </h2>
                <p className="panel-copy">
                  {profile.role === 'student'
                    ? 'Per-semester GPA summary cards — click any semester to inspect courses.'
                    : 'Per-semester summaries of verified result slips submitted by scoped students.'}
                </p>
              </div>
            </div>
            <Link href="/dashboard/results" className="ghost-button">
              <Icon name="upload" size={14} />
              <span>
                {profile.role === 'student' ? 'Full results & OCR' : 'Results register'}
              </span>
            </Link>
          </div>

          {profile.role === 'student' ? (
            !studentOverview || studentOverview.semesters.length === 0 ? (
              <div className="empty-state">
                <Icon name="fileText" size={22} />
                <div>
                  <strong style={{ display: 'block', marginBottom: 4 }}>
                    No uploaded result slips yet
                  </strong>
                  <span>
                    Upload your first semester slip on the Results page to unlock CGPA
                    trends, degree classification, and course-by-course breakdowns.
                  </span>
                </div>
                <Link href="/dashboard/results" className="primary-button">
                  <span>Upload first result slip</span>
                </Link>
              </div>
            ) : (
              <div className="dash-sem-stack">
                {studentOverview.semesters.map((sem) => (
                  <ExpandableSemesterCard
                    key={sem.key}
                    sem={sem}
                    expanded={expandedSemKeys.includes(sem.key)}
                    onToggle={() => toggleSemesterKey(sem.key)}
                  />
                ))}
              </div>
            )
          ) : cohortResults.length === 0 ? (
            <div className="empty-state">
              <Icon name="users" size={22} />
              <span>No assigned student academic records found in your scope yet.</span>
            </div>
          ) : (
            <div className="dash-cohort-breakdown">
              <div className="dm-search-wrap">
                <span className="dm-search-icon">
                  <Icon name="search" size={15} />
                </span>
                <input
                  type="text"
                  value={cohortSearch}
                  onChange={(e) => setCohortSearch(e.target.value)}
                  placeholder="Filter students by name, matric, or programme…"
                  aria-label="Filter uploaded results by student"
                />
              </div>

              {filteredCohortResults.length === 0 ? (
                <div className="empty-state">
                  <Icon name="search" size={20} />
                  <span>No matching students found.</span>
                </div>
              ) : (
                <div className="dash-cohort-list">
                  {filteredCohortResults.map((st) => (
                    <div key={st.user_id} className="dash-cohort-student">
                      <div className="dash-cohort-student-head">
                        <div>
                          <div className="dash-cohort-student-title">
                            <strong>{st.full_name}</strong>
                            <span className="mono">{st.matric_no}</span>
                            {st.is_at_risk ? (
                              <span className="status-pill is-carryover">At Risk</span>
                            ) : null}
                          </div>
                          <span className="dash-sem-meta">
                            {st.level} Level · {st.degree_class} · {st.courses_passed}{' '}
                            passed · {st.carryovers} carryover
                            {st.carryovers === 1 ? '' : 's'}
                          </span>
                        </div>

                        <div className="dash-cohort-cgpa">
                          <strong className="mono">
                            {st.cgpa !== null ? `CGPA ${st.cgpa.toFixed(2)}` : 'No GPA'}
                          </strong>
                          {st.cgpa_delta !== null ? (
                            <span
                              className={`dash-delta-tag ${
                                st.cgpa_delta > 0
                                  ? 'is-up'
                                  : st.cgpa_delta < 0
                                    ? 'is-down'
                                    : 'is-flat'
                              }`}
                            >
                              {formatDeltaLabel(st.cgpa_delta)}
                            </span>
                          ) : null}
                        </div>
                      </div>

                      {st.semesters.length === 0 ? (
                        <p className="dash-no-sem-note">
                          No semester result slips uploaded by this student yet.
                        </p>
                      ) : (
                        <div className="dash-sem-stack">
                          {st.semesters.map((sem) => {
                            const compKey = `${st.user_id}:${sem.key}`;
                            return (
                              <ExpandableSemesterCard
                                key={compKey}
                                sem={sem}
                                expanded={expandedSemKeys.includes(compKey)}
                                onToggle={() => toggleSemesterKey(compKey)}
                              />
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </article>

        {/* Right: Advising Meetings Scheduler & Upcoming Agenda */}
        <article
          className="card panel dash-meetings-panel"
          id="meetings"
          ref={meetingsSectionRef}
        >
          <div className="panel-header">
            <div className="panel-title-wrap">
              <div className="panel-icon">
                <Icon name="calendar" size={18} />
              </div>
              <div>
                <h2 className="panel-title">Advising meetings</h2>
                <p className="panel-copy">
                  {profile.role === 'student'
                    ? profile.assigned_advisor
                      ? `Supervisor: ${profile.assigned_advisor.name}`
                      : 'Book 1-on-1 sessions once an advisor is assigned'
                    : 'Schedule and manage advising sessions with your students'}
                </p>
              </div>
            </div>

            {canBookMeeting ? (
              <button
                type="button"
                className={bookingOpen ? 'ghost-button' : 'primary-button'}
                onClick={() => {
                  setBookingOpen((prev) => !prev);
                  setMeetingMessage(null);
                }}
              >
                <Icon name={bookingOpen ? 'x' : 'plus'} size={14} />
                <span>{bookingOpen ? 'Close' : 'Schedule'}</span>
              </button>
            ) : null}
          </div>

          {meetingMessage ? (
            <div
              className={`notice ${meetingMessage.type === 'error' ? 'error' : ''}`}
              role="status"
              style={{ marginBottom: 14 }}
            >
              <Icon
                name={meetingMessage.type === 'error' ? 'alert' : 'checkCircle'}
                size={16}
              />
              <span>{meetingMessage.text}</span>
            </div>
          ) : null}

          {bookingOpen ? (
            profile.role === 'student' && !profile.assigned_advisor ? (
              <div className="notice warning" style={{ marginBottom: 14 }}>
                <Icon name="alert" size={16} />
                <span>
                  Your Head of Department has not assigned a level advisor to your
                  cohort yet.
                </span>
              </div>
            ) : (
              <form className="meeting-form" onSubmit={handleBookMeeting}>
                {profile.role !== 'student' ? (
                  <label className="field">
                    <span>Student</span>
                    <select
                      value={selectedStudentId}
                      onChange={(e) => setSelectedStudentId(e.target.value)}
                      required
                    >
                      {advisingStudents.map((s) => (
                        <option key={s.user_id} value={s.user_id}>
                          {s.full_name} ({s.matric_no})
                          {s.is_at_risk && s.cgpa !== null
                            ? ` — At Risk (${s.cgpa.toFixed(2)})`
                            : s.cgpa !== null
                              ? ` — ${s.cgpa.toFixed(2)}`
                              : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}

                <label className="field">
                  <span>Topic</span>
                  <input
                    ref={topicInputRef}
                    type="text"
                    value={meetingTitle}
                    onChange={(e) => setMeetingTitle(e.target.value)}
                    placeholder="e.g. Carryover recovery & course registration"
                    minLength={3}
                    maxLength={160}
                    required
                  />
                </label>

                <div className="meeting-form-row">
                  <label className="field">
                    <span>Date &amp; time</span>
                    <input
                      type="datetime-local"
                      value={meetingDate}
                      onChange={(e) => setMeetingDate(e.target.value)}
                      required
                    />
                  </label>

                  <label className="field">
                    <span>Duration</span>
                    <select
                      value={meetingDuration}
                      onChange={(e) =>
                        setMeetingDuration(Number.parseInt(e.target.value, 10))
                      }
                    >
                      <option value={15}>15 mins</option>
                      <option value={30}>30 mins</option>
                      <option value={45}>45 mins</option>
                      <option value={60}>60 mins</option>
                    </select>
                  </label>
                </div>

                <div className="meeting-form-row">
                  <label className="field">
                    <span>Format</span>
                    <select
                      value={meetingMode}
                      onChange={(e) => setMeetingMode(e.target.value as MeetingMode)}
                    >
                      <option value="in_person">In-person / Office</option>
                      <option value="virtual">Virtual (Video call)</option>
                    </select>
                  </label>

                  <label className="field">
                    <span>
                      {meetingMode === 'virtual' ? 'Meeting link' : 'Office / Room'}
                    </span>
                    <input
                      type="text"
                      value={meetingLocation}
                      onChange={(e) => setMeetingLocation(e.target.value)}
                      placeholder={
                        meetingMode === 'virtual'
                          ? 'https://meet.google.com/...'
                          : 'Room 204, CS Building'
                      }
                      maxLength={240}
                    />
                  </label>
                </div>

                <label className="field">
                  <span>Agenda / Notes (optional)</span>
                  <textarea
                    rows={2}
                    value={meetingAgenda}
                    onChange={(e) => setMeetingAgenda(e.target.value)}
                    placeholder="Courses or academic questions to cover…"
                    maxLength={1000}
                  />
                </label>

                <div className="meeting-form-actions">
                  <button
                    type="button"
                    className="ghost-button"
                    onClick={() => setBookingOpen(false)}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="primary-button"
                    disabled={submittingMeeting}
                  >
                    <Icon name="calendar" size={14} />
                    <span>
                      {submittingMeeting
                        ? 'Scheduling…'
                        : profile.role === 'student'
                          ? 'Request meeting'
                          : 'Confirm & notify'}
                    </span>
                  </button>
                </div>
              </form>
            )
          ) : null}

          <div className="dm-tabs meeting-tabs" role="tablist" aria-label="Meeting filters">
            <button
              type="button"
              role="tab"
              aria-selected={meetingTab === 'upcoming'}
              className={meetingTab === 'upcoming' ? 'active' : ''}
              onClick={() => setMeetingTab('upcoming')}
            >
              Upcoming (
              {
                meetings.filter(
                  (m) => m.status !== 'completed' && m.status !== 'cancelled'
                ).length
              }
              )
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={meetingTab === 'pending'}
              className={meetingTab === 'pending' ? 'active' : ''}
              onClick={() => setMeetingTab('pending')}
            >
              Pending (
              {
                meetings.filter(
                  (m) => m.status === 'requested' || m.status === 'rescheduled'
                ).length
              }
              )
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={meetingTab === 'past'}
              className={meetingTab === 'past' ? 'active' : ''}
              onClick={() => setMeetingTab('past')}
            >
              Past (
              {
                meetings.filter(
                  (m) => m.status === 'completed' || m.status === 'cancelled'
                ).length
              }
              )
            </button>
          </div>

          <div className="meeting-list">
            {filteredMeetings.length === 0 ? (
              <div className="empty-state">
                <Icon name="calendar" size={20} />
                <span>
                  {meetingTab === 'past'
                    ? 'No completed or cancelled meetings recorded.'
                    : 'No meetings scheduled in this view yet.'}
                </span>
              </div>
            ) : (
              filteredMeetings.map((m) => {
                const isClosed = m.status === 'completed' || m.status === 'cancelled';
                const canConfirm =
                  !isClosed &&
                  ((profile.role !== 'student' &&
                    (m.status === 'requested' || m.status === 'rescheduled')) ||
                    (profile.role === 'student' &&
                      m.status === 'rescheduled' &&
                      !m.is_requester));
                const isBusy = updatingMeetingId === m.id;

                return (
                  <div key={m.id} className="meeting-card">
                    <div className="meeting-card-top">
                      <strong>{m.title}</strong>
                      <span className={`meeting-status status-${m.status}`}>
                        {m.status}
                      </span>
                    </div>

                    <div className="meeting-card-meta">
                      <span className="mono">
                        <Icon name="clock" size={13} />
                        <span>
                          {formatMeetingWhen(m.scheduled_for)} · {m.duration_minutes}m
                        </span>
                      </span>
                      <span>
                        <Icon name="user" size={13} />
                        <span>
                          {profile.role === 'student'
                            ? m.advisor_name
                            : `${m.student_name}${
                                m.student_matric ? ` (${m.student_matric})` : ''
                              }`}
                        </span>
                      </span>
                      <span>
                        <Icon
                          name={m.meeting_mode === 'virtual' ? 'video' : 'mapPin'}
                          size={13}
                        />
                        <span>
                          {m.location_or_link ||
                            (m.meeting_mode === 'virtual'
                              ? 'Virtual session'
                              : 'Advisor office')}
                        </span>
                      </span>
                    </div>

                    {m.agenda ? <p className="meeting-agenda">{m.agenda}</p> : null}
                    {m.response_note ? (
                      <p className="meeting-note">Note: {m.response_note}</p>
                    ) : null}

                    {rescheduleId === m.id ? (
                      <div className="meeting-reschedule-box">
                        <input
                          type="datetime-local"
                          value={rescheduleDate}
                          onChange={(e) => setRescheduleDate(e.target.value)}
                          aria-label="New meeting date and time"
                        />
                        <input
                          type="text"
                          value={rescheduleNote}
                          onChange={(e) => setRescheduleNote(e.target.value)}
                          placeholder="Reason / new room or link note"
                        />
                        <div className="meeting-actions-row">
                          <button
                            type="button"
                            className="ghost-button"
                            onClick={() => setRescheduleId(null)}
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            className="primary-button"
                            disabled={isBusy}
                            onClick={() =>
                              handleMeetingAction(m.id, 'rescheduled', {
                                scheduledFor: new Date(rescheduleDate).toISOString(),
                                responseNote: rescheduleNote,
                              })
                            }
                          >
                            Save new time
                          </button>
                        </div>
                      </div>
                    ) : !isClosed ? (
                      <div className="meeting-actions-row">
                        {canConfirm ? (
                          <button
                            type="button"
                            className="primary-button"
                            disabled={isBusy}
                            onClick={() => handleMeetingAction(m.id, 'confirmed')}
                          >
                            Confirm
                          </button>
                        ) : null}

                        {profile.role !== 'student' && m.status === 'confirmed' ? (
                          <button
                            type="button"
                            className="secondary-button"
                            disabled={isBusy}
                            onClick={() => handleMeetingAction(m.id, 'completed')}
                          >
                            Mark completed
                          </button>
                        ) : null}

                        <button
                          type="button"
                          className="ghost-button"
                          disabled={isBusy}
                          onClick={() => {
                            setRescheduleId(m.id);
                            setRescheduleDate(getDefaultSlotValue());
                            setRescheduleNote('');
                          }}
                        >
                          Reschedule
                        </button>

                        <button
                          type="button"
                          className="ghost-button"
                          disabled={isBusy}
                          onClick={() => handleMeetingAction(m.id, 'cancelled')}
                        >
                          Cancel
                        </button>
                      </div>
                    ) : null}
                  </div>
                );
              })
            )}
          </div>
        </article>
      </section>
      )}
    </main>
  );
}
