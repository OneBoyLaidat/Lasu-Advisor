'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/browser';
import type {
  AdminStatsSummary,
  AdvisingMeeting,
  AdvisingStudentOption,
  AtRiskStudentAlert,
  CohortAdvisorOption,
  CohortLevelRow,
  CohortStudentResultSummary,
  CoverageClassRow,
  CoverageLecturerRow,
  DeanDashboardSummary,
  DeanDepartmentOverviewRow,
  DeanDepartmentRiskRow,
  DeanDepartmentStudentRow,
  DepartmentClassOption,
  DepartmentOption,
  FacultyOption,
  HodLecturerPerformanceRow,
  KpiCard,
  MeetingMode,
  MeetingStatus,
  Profile,
  ResultScanLog,
  Role,
  ScopedDepartmentOption,
  SemesterBreakdown,
  StaffMemberRecord,
  StudentAcademicOverview,
} from '@/lib/types';
import { AdminConsole } from './admin-console';
import { BrandLogoMark } from './brand';
import { DeanDashboardPanel } from './dean-dashboard-panel';
import { HodCohortManager } from './hod-cohort-manager';
import { Icon } from './icons';
import { StudentProfileModal } from './student-profile-modal';

const ROLE_EYEBROWS: Record<Role, string> = {
  student: 'STUDENT · ACADEMIC OVERVIEW',
  lecturer: 'LEVEL ADVISOR · COHORT OVERVIEW',
  hod: 'HEAD OF DEPARTMENT · OVERVIEW',
  dean: 'FACULTY DEAN · OVERVIEW',
  admin: 'PORTAL ADMINISTRATION · OVERVIEW',
};

const ROLE_LABELS: Record<Role, string> = {
  student: 'Student',
  lecturer: 'Level Advisor',
  hod: 'Head of Department',
  dean: 'Faculty Dean',
  admin: 'Portal Administrator',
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
  scopedDepartments = [],
  recentScans = [],
  adminData,
  deanData,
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
  scopedDepartments?: ScopedDepartmentOption[];
  recentScans?: ResultScanLog[];
  adminData?: {
    currentUserId?: string;
    stats: AdminStatsSummary;
    staff: StaffMemberRecord[];
    faculties: FacultyOption[];
    departments: DepartmentOption[];
    classes: DepartmentClassOption[];
  } | null;
  deanData?: {
    summary: DeanDashboardSummary;
    riskBreakdown: DeanDepartmentRiskRow[];
    classCoverage?: CoverageClassRow[];
    lecturerRoster?: CoverageLecturerRow[];
    departmentCards?: DeanDepartmentOverviewRow[];
    departmentStudents?: DeanDepartmentStudentRow[];
  } | null;
  hodCohorts?: {
    levels: CohortLevelRow[];
    advisors: CohortAdvisorOption[];
    classCoverage?: CoverageClassRow[];
    lecturerRoster?: CoverageLecturerRow[];
    lecturerPerformance?: HodLecturerPerformanceRow[];
  } | null;
  initialScheduleWith: string | null;
}) {
  const isAcademicStaff =
    profile.role === 'lecturer' ||
    profile.role === 'hod' ||
    profile.role === 'dean';

  const profileChipSubtitle =
    profile.role === 'dean'
      ? deanData?.summary.faculty_name || profile.faculty || ROLE_LABELS[profile.role]
      : profile.department || profile.faculty || ROLE_LABELS[profile.role];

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
  const [profileModalStudent, setProfileModalStudent] =
    useState<CohortStudentResultSummary | null>(null);

  function openStudentProfile(userId: string) {
    const found = cohortResults.find((c) => c.user_id === userId);
    if (found) {
      setProfileModalStudent(found);
      return;
    }
    const riskFallback = atRiskStudents.find((r) => r.user_id === userId);
    if (riskFallback) {
      setProfileModalStudent({
        user_id: riskFallback.user_id,
        full_name: riskFallback.full_name,
        matric_no: riskFallback.matric_no,
        level: riskFallback.level,
        programme: riskFallback.programme,
        admission_session: '',
        cgpa: riskFallback.cgpa,
        cgpa_delta: riskFallback.cgpa_delta,
        cgpa_trend: 'down',
        degree_class: riskFallback.degree_class,
        is_at_risk: true,
        last_semester_gpa: null,
        trend_label: 'Declining performance',
        trend_severity: 'danger',
        trend_summary: 'CGPA is below Second Class Lower (2.40).',
        courses_passed: 0,
        carryovers: riskFallback.carryovers,
        credits_earned: 0,
        credits_required: 120,
        submissions_count: 0,
        semesters: [],
      });
      return;
    }

    const deanStudentFallback = deanData?.departmentStudents?.find(
      (s) => s.user_id === userId
    );
    if (deanStudentFallback) {
      setProfileModalStudent({
        user_id: deanStudentFallback.user_id,
        full_name: deanStudentFallback.full_name,
        matric_no: deanStudentFallback.matric_no,
        level: deanStudentFallback.level,
        programme: deanStudentFallback.department_name,
        admission_session: '',
        cgpa: deanStudentFallback.cgpa,
        cgpa_delta: deanStudentFallback.cgpa_delta,
        cgpa_trend: 'flat',
        degree_class: deanStudentFallback.degree_class,
        is_at_risk: deanStudentFallback.is_at_risk,
        last_semester_gpa: null,
        trend_label: 'Awaiting history',
        trend_severity: deanStudentFallback.is_at_risk ? 'danger' : 'neutral',
        trend_summary: deanStudentFallback.is_at_risk
          ? 'CGPA is below Second Class Lower (2.40).'
          : 'Student standing tracked in departmental cohort.',
        courses_passed: deanStudentFallback.courses_passed,
        carryovers: deanStudentFallback.carryovers,
        credits_earned: 0,
        credits_required: 120,
        submissions_count: 0,
        semesters: [],
      });
    }
  }

  // Advising meetings state (students are read-only; staff support individual + bulk dept/cohort)
  const [meetings, setMeetings] = useState<AdvisingMeeting[]>(initialMeetings);
  const [meetingTab, setMeetingTab] = useState<'upcoming' | 'pending' | 'past'>('upcoming');
  const [bookingOpen, setBookingOpen] = useState(
    Boolean(isAcademicStaff && initialScheduleWith)
  );
  const [scheduleMode, setScheduleMode] = useState<'individual' | 'department'>(
    () => (isAcademicStaff && advisingStudents.length === 0 && scopedDepartments.length > 0 ? 'department' : 'individual')
  );
  const [selectedStudentId, setSelectedStudentId] = useState<string>(() => {
    if (
      initialScheduleWith &&
      advisingStudents.some((s) => s.user_id === initialScheduleWith)
    ) {
      return initialScheduleWith;
    }
    return advisingStudents[0]?.user_id ?? '';
  });
  const [selectedDeptId, setSelectedDeptId] = useState<string>(
    scopedDepartments[0]?.id ?? ''
  );
  const [selectedTargetLevel, setSelectedTargetLevel] = useState<string>('all');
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
      const res = await fetch('/api/appointments', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as { meetings?: AdvisingMeeting[] };
      if (data.meetings) setMeetings(data.meetings);
    } catch {
      // Ignore transient refresh failures
    }
  }, []);

  useEffect(() => {
    if (profile.role === 'admin') return;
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
  }, [supabase, refreshMeetings, profile.role]);

  function toggleSemesterKey(key: string) {
    setExpandedSemKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  }

  function focusScheduler(studentUserId?: string) {
    if (!isAcademicStaff) return;
    setScheduleMode('individual');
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

  function focusDepartmentScheduler(departmentId: string) {
    if (!isAcademicStaff) return;
    setScheduleMode('department');
    setSelectedDeptId(departmentId);
    setSelectedTargetLevel('all');
    setBookingOpen(true);
    setMeetingMessage(null);
    meetingsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setTimeout(() => {
      topicInputRef.current?.focus();
    }, 260);
  }

  async function handleBookMeeting(e: React.FormEvent) {
    e.preventDefault();
    if (!isAcademicStaff || submittingMeeting) return;
    setMeetingMessage(null);
    setSubmittingMeeting(true);

    try {
      const res = await fetch('/api/appointments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetType: scheduleMode,
          studentId: scheduleMode === 'individual' ? selectedStudentId : undefined,
          departmentId: scheduleMode === 'department' ? selectedDeptId : undefined,
          targetLevel:
            scheduleMode === 'department' ? selectedTargetLevel : undefined,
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
        scheduledCount?: number;
        scopeLabel?: string;
        meetings?: AdvisingMeeting[];
      };

      if (!res.ok || !payload.meetings) {
        setMeetingMessage({
          type: 'error',
          text: payload.error || 'Unable to schedule appointment.',
        });
        return;
      }

      setMeetings(payload.meetings);
      setMeetingAgenda('');
      setMeetingLocation('');
      setBookingOpen(false);
      setMeetingTab('upcoming');
      setMeetingMessage({
        type: 'ok',
        text:
          scheduleMode === 'department' && payload.scheduledCount
            ? `Scheduled "${meetingTitle}" across ${payload.scheduledCount} student${
                payload.scheduledCount === 1 ? '' : 's'
              } in ${payload.scopeLabel || 'selected cohort'}.`
            : 'Advising appointment scheduled and student notified.',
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
    if (!isAcademicStaff) return;
    setUpdatingMeetingId(meetingId);
    setMeetingMessage(null);
    try {
      const res = await fetch('/api/appointments', {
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
          text: payload.error || 'Unable to update appointment.',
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
    return !q
      ? cohortResults
      : cohortResults.filter(
          (s) =>
            s.full_name.toLowerCase().includes(q) ||
            s.matric_no.toLowerCase().includes(q) ||
            s.programme.toLowerCase().includes(q)
        );
  }, [cohortResults, cohortSearch]);

  const selectedDeptObj = useMemo(
    () => scopedDepartments.find((d) => d.id === selectedDeptId) ?? null,
    [scopedDepartments, selectedDeptId]
  );

  const canBookMeeting =
    isAcademicStaff &&
    (advisingStudents.length > 0 || scopedDepartments.length > 0);

  const latestFlaggedScan = useMemo(
    () =>
      recentScans.find(
        (s) =>
          s.validation_status === 'matric_mismatch' ||
          s.validation_status === 'fault_detected' ||
          s.validation_status === 'invalid'
      ) ?? null,
    [recentScans]
  );

  const subtitleLabel =
    profile.role === 'dean'
      ? deanData?.summary.faculty_name || profile.faculty || 'Assigned Faculty'
      : profile.role === 'student'
        ? [
            profile.department || profile.faculty || 'Lagos State University',
            profile.level,
          ]
            .filter(Boolean)
            .join(' · ')
        : profile.department || profile.faculty || 'Lagos State University';

  return (
    <main className="page">
      <header className="dash-header">
        <div className="dash-header-brand">
          <BrandLogoMark size={52} className="dash-header-mark" />
          <div className="dash-title-group">
            <span className="eyebrow">
              <Icon name="layers" size={13} />
              <span>{ROLE_EYEBROWS[profile.role]}</span>
            </span>
            <h1 className="dash-title">Welcome, {profile.full_name}</h1>
            <p className="dash-subtitle">{subtitleLabel}</p>
          </div>
        </div>

        <Link href="/dashboard/profile" className="profile-chip">
          <div className="profile-avatar" aria-hidden="true">
            {getInitials(profile.full_name) || 'LA'}
          </div>
          <div className="profile-chip-meta">
            <strong>{profile.full_name}</strong>
            <span>{profileChipSubtitle}</span>
          </div>
        </Link>
      </header>

      {/* ADMIN VIEW: Minimal 5 summary cards, User Provisioning Modal, Org Hierarchy & Filterable Staff Table */}
      {profile.role === 'admin' && adminData ? (
        <>
          <AdminConsole
            mode="dashboard"
            currentUserId={adminData.currentUserId}
            initialStats={adminData.stats}
            initialStaff={adminData.staff}
            initialFaculties={adminData.faculties}
            initialDepartments={adminData.departments}
            initialClasses={adminData.classes}
          />

          <section className="card panel" style={{ marginTop: 20 }}>
            <div className="panel-header" style={{ marginBottom: 0 }}>
              <div className="panel-title-wrap">
                <div className="panel-icon">
                  <Icon name="lock" size={18} />
                </div>
                <div>
                  <h2 className="panel-title">Password recovery queue</h2>
                  <p className="panel-copy">
                    Process account recovery and password reset requests submitted
                    by students and staff members.
                  </p>
                </div>
              </div>
              <Link
                href="/dashboard/profile#admin-resets-heading"
                className="secondary-button"
              >
                <Icon name="settings" size={15} />
                <span>Review reset requests</span>
              </Link>
            </div>
          </section>
        </>
      ) : null}

      {/* FACULTY DEAN VIEW: Strictly scoped to assigned faculty (6 clickable KPI cards + 5 Department Cards + Filterable Drill-Down Modal) */}
      {profile.role === 'dean' && deanData ? (
        <DeanDashboardPanel
          summary={deanData.summary}
          initialRiskBreakdown={deanData.riskBreakdown}
          classCoverage={deanData.classCoverage}
          lecturerRoster={deanData.lecturerRoster}
          departmentCards={deanData.departmentCards}
          departmentStudents={deanData.departmentStudents}
          onSelectDepartmentForMeeting={focusDepartmentScheduler}
          onOpenStudentProfile={openStudentProfile}
        />
      ) : null}

      {/* STUDENT / LECTURER / HOD: 3 Role KPI Cards */}
      {profile.role !== 'admin' && profile.role !== 'dean' ? (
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
      ) : null}

      {/* Student Assigned Level Advisor Card (Click to Message) */}
      {profile.role === 'student' ? (
        profile.assigned_advisor ? (
          <Link
            href={
              profile.assigned_advisor.id
                ? `/dashboard/messages?chatWith=${encodeURIComponent(
                    profile.assigned_advisor.id
                  )}`
                : '/dashboard/messages'
            }
            className="card advisor-card-banner"
            aria-label={`Message your level advisor ${profile.assigned_advisor.name}`}
          >
            <div className="advisor-card-main">
              <div className="advisor-card-avatar" aria-hidden="true">
                {getInitials(profile.assigned_advisor.name) || 'LA'}
              </div>
              <div className="advisor-card-meta">
                <span className="advisor-card-eyebrow">Your level advisor is</span>
                <strong>{profile.assigned_advisor.name}</strong>
                <span>
                  {[
                    profile.assigned_advisor.role_label,
                    profile.assigned_advisor.department,
                    profile.level,
                    `Advisee: ${profile.full_name}`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </div>
            </div>
            <span className="primary-button advisor-card-action">
              <Icon name="message" size={15} />
              <span>Message advisor</span>
            </span>
          </Link>
        ) : (
          <section className="card panel advisor-card-empty" aria-label="Level advisor status">
            <div className="empty-state">
              <Icon name="user" size={20} />
              <div>
                <span className="advisor-card-eyebrow" style={{ display: 'block', marginBottom: 4 }}>
                  Your level advisor is
                </span>
                <strong style={{ display: 'block', marginBottom: 4 }}>
                  Not assigned yet
                </strong>
                <span>
                  No level advisor has been assigned for {profile.full_name} (
                  {[profile.department, profile.level].filter(Boolean).join(' · ') ||
                    'Cohort'}
                  ) yet. Your Head of Department assigns one lecturer per level.
                </span>
              </div>
            </div>
          </section>
        )
      ) : null}

      {/* Student Real-Time PDF Validation Alert Banner */}
      {profile.role === 'student' && latestFlaggedScan ? (
        <section
          className="risk-alert-banner is-danger"
          role="status"
          aria-labelledby="student-scan-alert-heading"
        >
          <div className="risk-alert-content">
            <div className="risk-alert-icon">
              <Icon name="fileText" size={20} />
            </div>
            <div>
              <h2 id="student-scan-alert-heading">
                PDF validation alert ({latestFlaggedScan.document_name})
              </h2>
              <p>
                {latestFlaggedScan.anomalies[0] ||
                  'Your most recent PDF result scan flagged an academic or matriculation issue. Both you and your Level Advisor were notified.'}
              </p>
            </div>
          </div>
          <div className="risk-alert-actions">
            <Link href="/dashboard/results#verification" className="primary-button">
              <Icon name="upload" size={15} />
              <span>Review scan</span>
            </Link>
            <Link
              href={
                profile.assigned_advisor?.id
                  ? `/dashboard/messages?chatWith=${encodeURIComponent(
                      profile.assigned_advisor.id
                    )}`
                  : '/dashboard/messages'
              }
              className="ghost-button"
            >
              <Icon name="message" size={15} />
              <span>Message advisor</span>
            </Link>
          </div>
        </section>
      ) : null}

      {/* Multi-Semester Academic Trend Alert Banner — Student */}
      {profile.role === 'student' &&
      studentOverview &&
      studentOverview.semesters.length > 0 &&
      studentOverview.trend_label !== 'Awaiting history' ? (
        <section
          className={`risk-alert-banner ${
            studentOverview.trend_severity === 'danger'
              ? 'is-danger'
              : studentOverview.trend_severity === 'warning'
                ? 'is-warning'
                : studentOverview.trend_severity === 'brand'
                  ? 'is-nominal'
                  : ''
          }`}
          role="status"
          aria-labelledby="student-trend-heading"
        >
          <div className="risk-alert-content">
            <div
              className={`risk-alert-icon ${
                studentOverview.trend_severity === 'brand'
                  ? 'is-brand'
                  : studentOverview.trend_severity === 'warning'
                    ? 'is-warning'
                    : ''
              }`}
            >
              <Icon
                name={
                  studentOverview.trend_severity === 'danger' ||
                  studentOverview.trend_severity === 'warning'
                    ? 'trendingDown'
                    : 'trendingUp'
                }
                size={20}
              />
            </div>
            <div>
              <h2 id="student-trend-heading">
                Performance trend: {studentOverview.trend_label}
              </h2>
              <p>{studentOverview.trend_summary}</p>
            </div>
          </div>
          <div className="risk-alert-actions">
            <Link href="/dashboard/results" className="ghost-button">
              <span>View semesters</span>
            </Link>
          </div>
        </section>
      ) : null}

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
                <strong>Second Class Lower (2.40)</strong> threshold. Message your
                assigned level advisor to review carryover retakes and advising
                appointments.
              </p>
            </div>
          </div>
          <div className="risk-alert-actions">
            <Link
              href={
                profile.assigned_advisor?.id
                  ? `/dashboard/messages?chatWith=${encodeURIComponent(
                      profile.assigned_advisor.id
                    )}`
                  : '/dashboard/messages'
              }
              className="primary-button"
            >
              <Icon name="message" size={15} />
              <span>Message advisor</span>
            </Link>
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
                  {atRiskStudents.length} scoped student
                  {atRiskStudents.length === 1 ? '' : 's'} currently in Third Class or
                  Pass standing requiring advising follow-up.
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
                <button
                  type="button"
                  className="risk-student-info risk-student-trigger"
                  onClick={() => openStudentProfile(st.user_id)}
                >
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
                </button>

                <div className="risk-student-actions">
                  <button
                    type="button"
                    className="ghost-button"
                    onClick={() => openStudentProfile(st.user_id)}
                  >
                    <Icon name="user" size={14} />
                    <span>View profile</span>
                  </button>
                  <Link
                    href={`/dashboard/messages?chatWith=${encodeURIComponent(st.user_id)}`}
                    className="ghost-button"
                  >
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

      {/* HOD Exclusive: Level Cohort Assignment & Lecturer Pass Rate Console */}
      {profile.role === 'hod' ? (
        <div style={{ marginTop: 20 }}>
          <HodCohortManager
            departmentName={profile.department}
            initialLevels={hodCohorts?.levels}
            initialAdvisors={hodCohorts?.advisors}
            initialClassCoverage={hodCohorts?.classCoverage}
            initialLecturerRoster={hodCohorts?.lecturerRoster}
            initialLecturerPerformance={hodCohorts?.lecturerPerformance}
          />
        </div>
      ) : null}

      {/* Main Workspace for Academic Staff & Students (Strictly excluded for Admin) */}
      {profile.role !== 'admin' ? (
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
                      : 'Scoped uploaded results'}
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
                  {profile.role === 'student' ? 'Full results & PDF' : 'Results register'}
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
                      Upload your first semester PDF slip on the Results page to unlock
                      CGPA trends, degree classification, and course-by-course
                      breakdowns.
                    </span>
                  </div>
                  <Link href="/dashboard/results" className="primary-button">
                    <span>Upload PDF result slip</span>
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
                              <button
                                type="button"
                                className="student-name-link"
                                onClick={() => openStudentProfile(st.user_id)}
                              >
                                {st.full_name}
                              </button>
                              <span className="mono">{st.matric_no}</span>
                              {st.is_at_risk ? (
                                <span className="status-pill is-carryover">At Risk</span>
                              ) : null}
                            </div>
                            <span className="dash-sem-meta">
                              {st.level} Level · {st.degree_class}
                              {st.trend_label && st.trend_label !== 'Awaiting history'
                                ? ` · ${st.trend_label}`
                                : ''}{' '}
                              · {st.courses_passed} passed · {st.carryovers} carryover
                              {st.carryovers === 1 ? '' : 's'}
                            </span>
                          </div>

                          <div className="dash-cohort-head-right">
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

                            <div className="table-inline-actions">
                              <button
                                type="button"
                                className="ghost-button"
                                onClick={() => openStudentProfile(st.user_id)}
                              >
                                <Icon name="user" size={14} />
                                <span>Profile</span>
                              </button>
                              <Link
                                href={`/dashboard/messages?chatWith=${encodeURIComponent(
                                  st.user_id
                                )}`}
                                className="ghost-button"
                              >
                                <Icon name="message" size={14} />
                                <span>Message</span>
                              </Link>
                            </div>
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

          {/* Right: Scheduled Appointments (Strictly Read-Only for Students; Individual + Bulk Scheduler for Staff) */}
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
                  <h2 className="panel-title">
                    {profile.role === 'student'
                      ? 'Scheduled appointments'
                      : 'Advising appointments'}
                  </h2>
                  <p className="panel-copy">
                    {profile.role === 'student'
                      ? profile.assigned_advisor
                        ? `Read-only schedule · Advisor: ${profile.assigned_advisor.name}`
                        : 'Read-only view of sessions scheduled by your Level Advisor'
                      : 'Schedule 1-on-1 or department-wide cohort sessions'}
                  </p>
                </div>
              </div>

              {profile.role === 'student' ? (
                <Link
                  href={
                    profile.assigned_advisor?.id
                      ? `/dashboard/messages?chatWith=${encodeURIComponent(
                          profile.assigned_advisor.id
                        )}`
                      : '/dashboard/messages'
                  }
                  className="ghost-button"
                >
                  <Icon name="message" size={14} />
                  <span>Message advisor</span>
                </Link>
              ) : canBookMeeting ? (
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

            {/* Staff-only Scheduling Form */}
            {isAcademicStaff && bookingOpen ? (
              <form className="meeting-form" onSubmit={handleBookMeeting}>
                <div
                  className="dm-tabs scheduler-mode-toggle"
                  role="tablist"
                  aria-label="Appointment audience"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={scheduleMode === 'individual'}
                    className={scheduleMode === 'individual' ? 'active' : ''}
                    disabled={advisingStudents.length === 0}
                    onClick={() => setScheduleMode('individual')}
                  >
                    <Icon name="user" size={14} />
                    <span>Individual student</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={scheduleMode === 'department'}
                    className={scheduleMode === 'department' ? 'active' : ''}
                    disabled={scopedDepartments.length === 0}
                    onClick={() => setScheduleMode('department')}
                  >
                    <Icon name="users" size={14} />
                    <span>Dept / class bulk</span>
                  </button>
                </div>

                {scheduleMode === 'individual' ? (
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
                ) : (
                  <div className="meeting-form-row">
                    <label className="field">
                      <span>Department</span>
                      <select
                        value={selectedDeptId}
                        onChange={(e) => setSelectedDeptId(e.target.value)}
                        required
                      >
                        {scopedDepartments.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name} ({d.code}) · {d.student_count} student
                            {d.student_count === 1 ? '' : 's'}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="field">
                      <span>Target class level</span>
                      <select
                        value={selectedTargetLevel}
                        onChange={(e) => setSelectedTargetLevel(e.target.value)}
                      >
                        <option value="all">All levels in department</option>
                        {(selectedDeptObj?.levels ?? [100, 200, 300, 400]).map(
                          (lvl) => (
                            <option key={lvl} value={String(lvl)}>
                              {lvl} Level cohort
                            </option>
                          )
                        )}
                      </select>
                    </label>
                  </div>
                )}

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
                      <option value={90}>90 mins</option>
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
                      {meetingMode === 'virtual' ? 'Meeting link' : 'Office / Venue'}
                    </span>
                    <input
                      type="text"
                      value={meetingLocation}
                      onChange={(e) => setMeetingLocation(e.target.value)}
                      placeholder={
                        meetingMode === 'virtual'
                          ? 'https://meet.google.com/...'
                          : 'Science Lecture Theatre / Room 204'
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
                    placeholder="Topics or documents to bring…"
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
                        : scheduleMode === 'department'
                          ? 'Schedule & notify cohort'
                          : 'Confirm & notify'}
                    </span>
                  </button>
                </div>
              </form>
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
                      ? 'No completed or cancelled appointments recorded.'
                      : profile.role === 'student'
                        ? 'No appointments scheduled by your Level Advisor yet.'
                        : 'No appointments scheduled in this view yet.'}
                  </span>
                </div>
              ) : (
                filteredMeetings.map((m) => {
                  const isClosed = m.status === 'completed' || m.status === 'cancelled';
                  const canConfirm =
                    isAcademicStaff &&
                    !isClosed &&
                    (m.status === 'requested' || m.status === 'rescheduled');
                  const isBusy = updatingMeetingId === m.id;

                  return (
                    <div key={m.id} className="meeting-card">
                      <div className="meeting-card-top">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <strong>{m.title}</strong>
                          {m.target_type === 'department' ? (
                            <span className="badge-chip">Cohort broadcast</span>
                          ) : null}
                        </div>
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

                      {/* Staff-only Reschedule & Status Action Controls (Students strictly read-only) */}
                      {isAcademicStaff && rescheduleId === m.id ? (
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
                      ) : isAcademicStaff && !isClosed ? (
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

                          {m.status === 'confirmed' ? (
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
      ) : null}

      <StudentProfileModal
        student={profileModalStudent}
        open={Boolean(profileModalStudent)}
        onClose={() => setProfileModalStudent(null)}
        onScheduleMeeting={isAcademicStaff ? focusScheduler : undefined}
      />
    </main>
  );
}
