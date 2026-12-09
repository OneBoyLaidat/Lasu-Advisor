import { cache } from 'react';
import { createClient as createAdminClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import { getSupabaseConfig, withTimeout } from '@/lib/supabase/config';
import {
  AT_RISK_CGPA_CUTOFF,
  calculateGradeFromScore,
  computeStudentAcademicOverview,
  getCurrentAcademicSession,
  getDegreeClassification,
} from '@/lib/academic';
import { normalizeMatric } from '@/lib/identity';
import {
  isSchemaCacheMissingTableError,
  makeDirectChatId,
  resolveDirectChatPermission,
} from '@/lib/scope';
import type { Database } from '@/lib/database.types';
import type {
  AdminStatsSummary,
  AdvisingMeeting,
  AdvisingStudentOption,
  AdvisorSummary,
  AtRiskStudentAlert,
  ChatMessage,
  ChatThread,
  CohortAdvisorOption,
  CohortAssignmentSummary,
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
  NotificationItem,
  Profile,
  ResultCourseRow,
  ResultScanFault,
  ResultScanLog,
  Role,
  ScopedDepartmentOption,
  StaffMemberRecord,
  StaffPositionFilter,
  StudentAcademicOverview,
} from '@/lib/types';

export function getServiceClient() {
  const config = getSupabaseConfig();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!config.configured || !serviceKey) return null;
  return createAdminClient<Database>(config.url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export function roleDisplayLabel(role: Role): string {
  switch (role) {
    case 'student':
      return 'Student';
    case 'lecturer':
      return 'Level Advisor';
    case 'hod':
      return 'Head of Department';
    case 'dean':
      return 'Faculty Dean';
    case 'admin':
      return 'Portal Administrator';
  }
}

export type AuthenticatedPortalContext = {
  userId: string;
  departmentId: string | null;
  facultyId: string | null;
  profile: Profile;
  notifications: NotificationItem[];
  unreadNotificationsCount: number;
  unreadMessagesCount: number;
  supabase: Awaited<ReturnType<typeof createClient>>;
  reader: NonNullable<ReturnType<typeof getServiceClient>> | Awaited<ReturnType<typeof createClient>>;
  service: ReturnType<typeof getServiceClient>;
  profileErrorMessage?: string;
};

type RawProfileRow = {
  id: string;
  full_name: string;
  role: Role;
  email: string | null;
  department_id: string | null;
  faculty_id: string | null;
  staff_id: string | null;
};

async function resolveAssignedAdvisorForStudent(
  reader: AuthenticatedPortalContext['reader'],
  departmentId: string | null,
  level: number,
  explicitAdvisorId: string | null | undefined
): Promise<{ advisorId: string | null; summary: AdvisorSummary | null }> {
  if (!departmentId) {
    return { advisorId: null, summary: null };
  }

  let adv: {
    id: string;
    full_name: string;
    role: Role;
    department_id: string | null;
    faculty_id: string | null;
  } | null = null;

  const targetLevel = Math.min(400, level);

  const { data: deptLevelAssignment } = await reader
    .from('adviser_assignments')
    .select('lecturer_id')
    .eq('department_id', departmentId)
    .eq('level', targetLevel)
    .is('ends_at', null)
    .order('starts_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (deptLevelAssignment?.lecturer_id) {
    const { data: cohortAdv } = await reader
      .from('profiles')
      .select('id, full_name, role, department_id, faculty_id')
      .eq('id', deptLevelAssignment.lecturer_id)
      .maybeSingle();

    if (
      cohortAdv &&
      cohortAdv.department_id === departmentId &&
      cohortAdv.role === 'lecturer'
    ) {
      adv = cohortAdv;
    }
  } else if (explicitAdvisorId) {
    const [{ data: explicitAdv }, { data: otherActive }] = await Promise.all([
      reader
        .from('profiles')
        .select('id, full_name, role, department_id, faculty_id')
        .eq('id', explicitAdvisorId)
        .maybeSingle(),
      reader
        .from('adviser_assignments')
        .select('department_id, level')
        .eq('lecturer_id', explicitAdvisorId)
        .is('ends_at', null)
        .limit(1)
        .maybeSingle(),
    ]);

    const conflictsOtherCohort =
      Boolean(otherActive) &&
      (otherActive?.department_id !== departmentId || otherActive?.level !== targetLevel);

    if (
      !conflictsOtherCohort &&
      explicitAdv &&
      explicitAdv.department_id === departmentId &&
      explicitAdv.role === 'lecturer'
    ) {
      adv = explicitAdv;
    }
  }

  if (!adv) {
    return { advisorId: null, summary: null };
  }

  const [deptRes, facRes] = await Promise.all([
    adv.department_id
      ? reader.from('departments').select('name').eq('id', adv.department_id).maybeSingle()
      : Promise.resolve({ data: null }),
    adv.faculty_id
      ? reader.from('faculties').select('name').eq('id', adv.faculty_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  return {
    advisorId: adv.id,
    summary: {
      id: adv.id,
      name: adv.full_name,
      staff_id: null,
      department: deptRes.data?.name ?? null,
      faculty: facRes.data?.name ?? null,
      role_label: roleDisplayLabel(adv.role),
      email: null,
    },
  };
}

export const getAuthenticatedPortalContext = cache(
  async (): Promise<
    | { authenticated: false }
    | { authenticated: true; incomplete: true; profileErrorMessage?: string }
    | ({ authenticated: true; incomplete: false } & AuthenticatedPortalContext)
  > => {
    const config = getSupabaseConfig();
    if (!config.configured) {
      return { authenticated: false };
    }

    let supabase: Awaited<ReturnType<typeof createClient>>;
    let user: { id: string; user_metadata?: Record<string, unknown> } | null = null;
    try {
      supabase = await createClient();
      const authRes = await withTimeout(supabase.auth.getUser(), 4500, null);
      user = authRes?.data?.user ?? null;
    } catch {
      return { authenticated: false };
    }

    if (!user) {
      return { authenticated: false };
    }

    let { data: baseProfile, error: profileError } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .maybeSingle();

    if (!baseProfile) {
      await supabase.rpc('ensure_student_profile');
      const retry = await supabase
        .from('profiles')
        .select('*')
        .eq('id', user.id)
        .maybeSingle();
      baseProfile = retry.data;
      if (retry.error) profileError = retry.error;
    }

    const service = getServiceClient();

    if (!baseProfile && service) {
      const serviceRead = await service
        .from('profiles')
        .select('*')
        .eq('id', user.id)
        .maybeSingle();
      baseProfile = serviceRead.data;

      if (!baseProfile) {
        const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
        const isStudent =
          meta.account_type === 'student' || typeof meta.matric_no === 'string';
        if (isStudent && typeof meta.matric_no === 'string') {
          const deptName =
            typeof meta.department === 'string' && meta.department.trim()
              ? meta.department.trim()
              : 'Computer Science';
          const { data: dept } = await service
            .from('departments')
            .select('id, faculty_id, name')
            .eq('name', deptName)
            .maybeSingle();

          if (dept) {
            const fullName =
              typeof meta.full_name === 'string' && meta.full_name.trim().length >= 2
                ? meta.full_name.trim()
                : 'LASU Student';
            await service.from('profiles').upsert(
              {
                id: user.id,
                full_name: fullName,
                role: 'student',
                email: null,
                staff_id: null,
                department_id: dept.id,
                faculty_id: dept.faculty_id,
              },
              { onConflict: 'id' }
            );

            const entryMode =
              meta.entry_mode === 'direct_entry' ? 'direct_entry' : 'utme';
            const rawDigits = String(meta.level ?? '').replace(/\D+/g, '');
            let levelNum = rawDigits
              ? Number.parseInt(rawDigits, 10)
              : entryMode === 'direct_entry'
                ? 200
                : 100;
            if (entryMode === 'direct_entry' && levelNum < 200) levelNum = 200;

            const studentPayload = {
              user_id: user.id,
              matric_no: normalizeMatric(meta.matric_no),
              programme:
                typeof meta.programme === 'string' && meta.programme.trim()
                  ? meta.programme.trim()
                  : dept.name,
              level: levelNum,
              admission_session:
                typeof meta.admission_session === 'string' &&
                /^\d{4}\/\d{4}$/.test(meta.admission_session)
                  ? meta.admission_session
                  : '2026/2027',
            };

            const { error: spErr } = await service
              .from('student_profiles')
              .upsert({ ...studentPayload, entry_mode: entryMode }, { onConflict: 'user_id' });
            if (spErr) {
              await service
                .from('student_profiles')
                .upsert(studentPayload as never, { onConflict: 'user_id' });
            }

            const reloaded = await service
              .from('profiles')
              .select('*')
              .eq('id', user.id)
              .maybeSingle();
            baseProfile = reloaded.data;
          }
        }
      }
    }

    if (!baseProfile) {
      return {
        authenticated: true,
        incomplete: true,
        profileErrorMessage: profileError?.message,
      };
    }

    const rawProfile = baseProfile as RawProfileRow;
    const reader = service ?? supabase;

    const [deptRes, facultyRes, studentRes, notifRes, unreadMsgRes] = await Promise.all([
      rawProfile.department_id
        ? reader
            .from('departments')
            .select('name')
            .eq('id', rawProfile.department_id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      rawProfile.faculty_id
        ? reader
            .from('faculties')
            .select('name')
            .eq('id', rawProfile.faculty_id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      rawProfile.role === 'student'
        ? (async () => {
            const full = await reader
              .from('student_profiles')
              .select(
                'matric_no, programme, level, admission_session, entry_mode, assigned_advisor_id, required_credits'
              )
              .eq('user_id', user.id)
              .maybeSingle();
            if (!full.error) return full;
            const legacy = await reader
              .from('student_profiles')
              .select('matric_no, programme, level, admission_session')
              .eq('user_id', user.id)
              .maybeSingle();
            return {
              data: legacy.data
                ? {
                    ...legacy.data,
                    entry_mode: 'utme' as const,
                    assigned_advisor_id: null,
                    required_credits: 120,
                  }
                : null,
            };
          })()
        : Promise.resolve({ data: null }),
      reader
        .from('notifications')
        .select('id, kind, title, body, href, read_at, created_at')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(20)
        .then((res) => (res.error ? { data: [] } : res)),
      reader
        .from('messages')
        .select('id', { count: 'exact', head: true })
        .eq('recipient_id', user.id)
        .is('read_at', null)
        .then((res) => (res.error ? { count: 0 } : res)),
    ]);

    let assignedAdvisor: AdvisorSummary | null = null;
    if (rawProfile.role === 'student' && studentRes.data) {
      const resolved = await resolveAssignedAdvisorForStudent(
        reader,
        rawProfile.department_id,
        studentRes.data.level,
        studentRes.data.assigned_advisor_id
      );
      assignedAdvisor = resolved.summary;
    }

    let assignedCohorts: CohortAssignmentSummary[] = [];
    let assignedStudentsCount = 0;

    if (rawProfile.role === 'lecturer') {
      const [{ data: assignments }, { data: deptStudents }] = await Promise.all([
        reader
          .from('adviser_assignments')
          .select('admission_session, level, department_id')
          .eq('lecturer_id', user.id)
          .is('ends_at', null),
        rawProfile.department_id
          ? reader
              .from('profiles')
              .select('id')
              .eq('role', 'student')
              .eq('department_id', rawProfile.department_id)
          : Promise.resolve({ data: [] }),
      ]);

      const deptStudentIds = (deptStudents ?? []).map((d) => d.id);
      const { data: deptAcademicRows } =
        deptStudentIds.length > 0
          ? await reader
              .from('student_profiles')
              .select('user_id, level, admission_session, assigned_advisor_id')
              .in('user_id', deptStudentIds)
          : { data: [] };

      const assignedLevels = new Set((assignments ?? []).map((a) => a.level));
      const levelCounts = new Map<number, { count: number; sessions: Set<string> }>();
      const seenStudents = new Set<string>();

      for (const st of deptAcademicRows ?? []) {
        const matchesLevel = assignedLevels.has(st.level);
        const matchesExplicit = st.assigned_advisor_id === user.id;
        if (!matchesLevel && !matchesExplicit) continue;
        seenStudents.add(st.user_id);

        const bucket = levelCounts.get(st.level) ?? {
          count: 0,
          sessions: new Set<string>(),
        };
        bucket.count += 1;
        if (st.admission_session) bucket.sessions.add(st.admission_session);
        levelCounts.set(st.level, bucket);
      }

      for (const lvl of Array.from(assignedLevels)) {
        if (!levelCounts.has(lvl)) {
          const matchingAssignment = (assignments ?? []).find((a) => a.level === lvl);
          levelCounts.set(lvl, {
            count: 0,
            sessions: new Set(
              matchingAssignment?.admission_session
                ? [matchingAssignment.admission_session]
                : []
            ),
          });
        }
      }

      assignedCohorts = Array.from(levelCounts.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([level, info]) => ({
          level,
          admission_session:
            Array.from(info.sessions).sort().join(', ') || 'All sessions',
          student_count: info.count,
        }));
      assignedStudentsCount = seenStudents.size;
    }

    const notifications = (notifRes.data ?? []) as NotificationItem[];
    const unreadNotificationsCount = notifications.filter((n) => !n.read_at).length;

    const profile: Profile = {
      full_name: rawProfile.full_name,
      role: rawProfile.role,
      email: rawProfile.email,
      department: deptRes.data?.name ?? null,
      faculty: facultyRes.data?.name ?? null,
      matric_no: studentRes.data?.matric_no ?? null,
      staff_id: rawProfile.staff_id,
      level: studentRes.data?.level ? `${studentRes.data.level} Level` : null,
      admission_session: studentRes.data?.admission_session ?? null,
      entry_mode: studentRes.data?.entry_mode ?? null,
      required_credits: studentRes.data?.required_credits ?? 120,
      assigned_advisor: assignedAdvisor,
      assigned_cohorts: assignedCohorts,
      assigned_students_count: assignedStudentsCount,
    };

    return {
      authenticated: true,
      incomplete: false,
      userId: user.id,
      departmentId: rawProfile.department_id,
      facultyId: rawProfile.faculty_id,
      profile,
      notifications,
      unreadNotificationsCount,
      unreadMessagesCount: unreadMsgRes.count ?? 0,
      supabase,
      reader,
      service,
    };
  }
);

async function fetchCoursesForStudents(
  reader: AuthenticatedPortalContext['reader'],
  studentIds: string[]
): Promise<Map<string, { overview: StudentAcademicOverview; submissionsCount: number }>> {
  const resultMap = new Map<
    string,
    { overview: StudentAcademicOverview; submissionsCount: number }
  >();
  if (studentIds.length === 0) return resultMap;

  const [{ data: studentRows }, { data: submissions }, { data: terms }] =
    await Promise.all([
      reader
        .from('student_profiles')
        .select('user_id, required_credits')
        .in('user_id', studentIds)
        .then((res) =>
          res.error
            ? reader
                .from('student_profiles')
                .select('user_id')
                .in('user_id', studentIds)
            : res
        ),
      reader
        .from('result_submissions')
        .select('id, student_id, term_id, document_name, status, session, semester, submitted_at')
        .in('student_id', studentIds)
        .order('submitted_at', { ascending: false })
        .then((res) =>
          res.error
            ? reader
                .from('result_submissions')
                .select('id, student_id, term_id, document_name, status, submitted_at')
                .in('student_id', studentIds)
                .order('submitted_at', { ascending: false })
            : res
        ),
      reader.from('academic_terms').select('id, session, semester'),
    ]);

  const requiredMap = new Map<string, number>();
  for (const r of (studentRows ?? []) as Array<{ user_id: string; required_credits?: number }>) {
    requiredMap.set(r.user_id, r.required_credits ?? 120);
  }

  const termMap = new Map<string, { session: string; semester: 1 | 2 }>();
  for (const t of terms ?? []) {
    termMap.set(t.id, {
      session: t.session,
      semester: t.semester === 2 ? 2 : 1,
    });
  }

  const subIds = (submissions ?? []).map((s) => s.id);
  const { data: rawCourses } =
    subIds.length > 0
      ? await reader
          .from('result_courses')
          .select('id, submission_id, course_code, course_title, units, score, grade, grade_point')
          .in('submission_id', subIds)
      : { data: [] };

  const coursesBySubmission = new Map<string, ResultCourseRow[]>();
  const subInfoMap = new Map<
    string,
    {
      student_id: string;
      session: string;
      semester: 1 | 2;
      document_name: string;
      status: string;
      submitted_at: string;
    }
  >();

  for (const sub of (submissions ?? []) as Array<{
    id: string;
    student_id: string;
    term_id: string | null;
    document_name: string;
    status: string;
    session?: string | null;
    semester?: number | null;
    submitted_at: string;
  }>) {
    const term = sub.term_id ? termMap.get(sub.term_id) : undefined;
    const session = sub.session || term?.session || getCurrentAcademicSession();
    const semester: 1 | 2 =
      sub.semester === 2 || term?.semester === 2 ? 2 : 1;
    subInfoMap.set(sub.id, {
      student_id: sub.student_id,
      session,
      semester,
      document_name: sub.document_name,
      status: sub.status,
      submitted_at: sub.submitted_at,
    });
  }

  for (const rc of rawCourses ?? []) {
    const subInfo = subInfoMap.get(rc.submission_id);
    if (!subInfo) continue;
    const graded = calculateGradeFromScore(Number(rc.score));
    const list = coursesBySubmission.get(rc.submission_id) ?? [];
    list.push({
      id: rc.id,
      course_code: rc.course_code,
      course_title: rc.course_title || `${rc.course_code} Course`,
      units: Number(rc.units),
      score: Number(rc.score),
      grade: (rc.grade as ResultCourseRow['grade']) || graded.grade,
      grade_point: Number(rc.grade_point ?? graded.gradePoint),
      passed: (rc.grade || graded.grade) !== 'F',
      session: subInfo.session,
      semester: subInfo.semester,
    });
    coursesBySubmission.set(rc.submission_id, list);
  }

  for (const sid of studentIds) {
    const studentSubs = Array.from(subInfoMap.entries())
      .filter(([, info]) => info.student_id === sid)
      .map(([id, info]) => ({
        id,
        document_name: info.document_name,
        session: info.session,
        semester: info.semester,
        status: info.status,
        submitted_at: info.submitted_at,
        course_count: (coursesBySubmission.get(id) ?? []).length,
      }));
    const allCourses = studentSubs.flatMap((s) => coursesBySubmission.get(s.id) ?? []);
    resultMap.set(sid, {
      overview: computeStudentAcademicOverview(
        allCourses,
        requiredMap.get(sid) ?? 120,
        studentSubs
      ),
      submissionsCount: studentSubs.length,
    });
  }

  return resultMap;
}

export async function getScopedStudentIds(
  ctx: AuthenticatedPortalContext
): Promise<string[]> {
  if (ctx.profile.role === 'student') {
    return [ctx.userId];
  }

  // Admin must never see or inspect student results
  if (ctx.profile.role === 'admin') {
    return [];
  }

  if (ctx.profile.role === 'lecturer') {
    if (!ctx.departmentId) {
      return [];
    }

    const [{ data: assignments }, { data: deptStudents }, { data: explicitStudents }] =
      await Promise.all([
        ctx.reader
          .from('adviser_assignments')
          .select('level, department_id')
          .eq('lecturer_id', ctx.userId)
          .eq('department_id', ctx.departmentId)
          .is('ends_at', null),
        ctx.reader
          .from('profiles')
          .select('id')
          .eq('role', 'student')
          .eq('department_id', ctx.departmentId),
        ctx.reader
          .from('student_profiles')
          .select('user_id')
          .eq('assigned_advisor_id', ctx.userId)
          .then((res) => (res.error ? { data: [] } : res)),
      ]);

    const deptIds = (deptStudents ?? []).map((d) => d.id);
    const deptIdSet = new Set(deptIds);
    const ids = new Set<string>(
      (explicitStudents ?? [])
        .map((s) => s.user_id)
        .filter((uid) => deptIdSet.has(uid))
    );
    const assignedLevels = new Set<number>((assignments ?? []).map((a) => a.level));

    if (assignedLevels.size > 0 && deptIds.length > 0) {
      const { data: deptAcademicRows } = await ctx.reader
        .from('student_profiles')
        .select('user_id, level')
        .in('user_id', deptIds);

      for (const st of deptAcademicRows ?? []) {
        if (assignedLevels.has(Math.min(400, st.level))) {
          ids.add(st.user_id);
        }
      }
    }

    return Array.from(ids);
  }

  if (ctx.profile.role === 'hod' && ctx.departmentId) {
    const { data } = await ctx.reader
      .from('profiles')
      .select('id')
      .eq('role', 'student')
      .eq('department_id', ctx.departmentId);
    return (data ?? []).map((r) => r.id);
  }

  if (ctx.profile.role === 'dean' && ctx.facultyId) {
    const { data } = await ctx.reader
      .from('profiles')
      .select('id')
      .eq('role', 'student')
      .eq('faculty_id', ctx.facultyId);
    return (data ?? []).map((r) => r.id);
  }

  return [];
}

function formatSignedDelta(delta: number | null, suffix: string): string | null {
  if (delta === null) return null;
  if (delta > 0) return `↑ +${delta.toFixed(2)} ${suffix}`;
  if (delta < 0) return `↓ ${delta.toFixed(2)} ${suffix}`;
  return `→ 0.00 ${suffix}`;
}

function getDeltaTone(delta: number | null): 'up' | 'down' | 'flat' {
  if (delta === null || delta === 0) return 'flat';
  return delta > 0 ? 'up' : 'down';
}

function buildStudentKpis(
  overview: StudentAcademicOverview
): KpiCard[] {
  const cgpa = overview.cgpa;
  const classification = getDegreeClassification(cgpa);
  const carryovers = overview.carryover_count;
  const cgpaDeltaText = formatSignedDelta(overview.cgpa_delta, 'vs prior semester');
  const lastGpaDeltaText = formatSignedDelta(
    overview.last_semester_gpa_delta,
    'vs previous term'
  );

  return [
    {
      label: 'CGPA',
      value: cgpa !== null ? cgpa.toFixed(2) : '—',
      badge: classification.label,
      delta:
        cgpaDeltaText ??
        (cgpa !== null ? 'Initial semester recorded' : 'Awaiting first results'),
      deltaTone: getDeltaTone(overview.cgpa_delta),
      note: 'Nigerian 5.00 scale',
      icon: 'award',
      tone: classification.isAtRisk ? classification.tone : 'brand',
    },
    {
      label: 'Last Semester GPA',
      value:
        overview.last_semester_gpa !== null
          ? overview.last_semester_gpa.toFixed(2)
          : '—',
      badge: overview.last_semester_label ? 'Latest term' : null,
      delta:
        lastGpaDeltaText ??
        (overview.last_semester_gpa !== null
          ? 'Baseline semester GPA'
          : 'No semester logged'),
      deltaTone: getDeltaTone(overview.last_semester_gpa_delta),
      note: overview.last_semester_label || 'Upload a result slip to track GPA',
      icon: 'graduation',
      tone:
        overview.last_semester_gpa !== null && overview.last_semester_gpa < 2.4
          ? 'warning'
          : 'default',
    },
    {
      label: 'Carryovers',
      value: carryovers,
      note: carryovers === 0 ? 'Clear academic standing' : 'Courses requiring retake',
      icon: 'alert',
      tone: carryovers > 0 ? 'danger' : 'brand',
    },
  ];
}

function buildCohortKpis(
  role: 'lecturer' | 'hod' | 'dean',
  profile: Profile,
  cohortResults: CohortStudentResultSummary[],
  activeAdvisorsCount: number
): KpiCard[] {
  let withCarryovers = 0;
  let atRiskCount = 0;
  let cgpaSum = 0;
  let cgpaCount = 0;

  for (const entry of cohortResults) {
    if (entry.carryovers > 0) withCarryovers += 1;
    if (entry.is_at_risk) atRiskCount += 1;
    if (entry.cgpa !== null) {
      cgpaSum += entry.cgpa;
      cgpaCount += 1;
    }
  }

  const avgCgpa = cgpaCount > 0 ? (cgpaSum / cgpaCount).toFixed(2) : '—';
  const avgClass =
    cgpaCount > 0 ? getDegreeClassification(cgpaSum / cgpaCount).label : null;

  if (role === 'lecturer') {
    return [
      {
        label: 'Assigned Students',
        value: cohortResults.length,
        note:
          profile.assigned_cohorts && profile.assigned_cohorts.length > 0
            ? `${profile.assigned_cohorts.map((c) => `${c.level}L`).join(', ')} cohort(s)`
            : 'Active level cohort',
        icon: 'users',
        tone: 'brand',
      },
      {
        label: 'Students at Risk (< 2.40)',
        value: atRiskCount,
        badge: withCarryovers > 0 ? `${withCarryovers} with carryovers` : null,
        note:
          atRiskCount > 0
            ? 'Below Second Class Lower · Advising needed'
            : 'All graded advisees at 2:2 or above',
        icon: 'alert',
        tone: atRiskCount > 0 ? 'danger' : 'brand',
      },
      {
        label: 'Cohort Average CGPA',
        value: avgCgpa,
        badge: avgClass,
        note: cgpaCount > 0 ? `Across ${cgpaCount} graded student(s)` : 'Awaiting graded results',
        icon: 'award',
        tone: 'default',
      },
    ];
  }

  if (role === 'hod') {
    return [
      {
        label: 'Department Students',
        value: cohortResults.length,
        note: `${activeAdvisorsCount} active level advisor(s)`,
        icon: 'users',
        tone: 'brand',
      },
      {
        label: 'At-Risk Students (< 2.40)',
        value: atRiskCount,
        note:
          atRiskCount > 0
            ? 'Below Second Class Lower standing'
            : 'No students below 2.40 CGPA',
        icon: 'alert',
        tone: atRiskCount > 0 ? 'danger' : 'brand',
      },
      {
        label: 'Department Avg. CGPA',
        value: avgCgpa,
        badge: avgClass,
        note: cgpaCount > 0 ? `Across ${cgpaCount} graded student(s)` : 'Awaiting graded results',
        icon: 'graduation',
        tone: 'default',
      },
    ];
  }

  return [
    {
      label: 'Faculty Students',
      value: cohortResults.length,
      note: profile.faculty || 'Faculty-wide enrollment',
      icon: 'users',
      tone: 'brand',
    },
    {
      label: 'At-Risk Students (< 2.40)',
      value: atRiskCount,
      note: 'Below Second Class Lower standing',
      icon: 'alert',
      tone: atRiskCount > 0 ? 'danger' : 'brand',
    },
    {
      label: 'Faculty Avg. CGPA',
      value: avgCgpa,
      badge: avgClass,
      note: cgpaCount > 0 ? `Across ${cgpaCount} graded student(s)` : 'Awaiting graded results',
      icon: 'award',
      tone: 'default',
    },
  ];
}

export async function getAdminKpis(
  ctx: AuthenticatedPortalContext
): Promise<KpiCard[]> {
  const [usersRes, staffRes, resetsRes] = await Promise.all([
    ctx.reader.from('profiles').select('id', { count: 'exact', head: true }),
    ctx.reader
      .from('profiles')
      .select('id', { count: 'exact', head: true })
      .in('role', ['lecturer', 'hod', 'dean', 'admin']),
    ctx.reader
      .from('password_reset_requests')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'pending')
      .then((res) => (res.error ? { count: 0 } : res)),
  ]);

  return [
    {
      label: 'Total Portal Users',
      value: usersRes.count ?? 0,
      note: 'Students & academic staff',
      icon: 'users',
      tone: 'brand',
    },
    {
      label: 'Academic & Portal Staff',
      value: staffRes.count ?? 0,
      note: 'Manage accounts in Staff console',
      icon: 'shield',
      tone: 'default',
    },
    {
      label: 'Pending Password Resets',
      value: resetsRes.count ?? 0,
      note: 'Resolve in Profile / Settings',
      icon: 'lock',
      tone: (resetsRes.count ?? 0) > 0 ? 'warning' : 'default',
    },
  ];
}

export async function getResultsPageData(
  ctx: AuthenticatedPortalContext
): Promise<{
  studentOverview: StudentAcademicOverview | null;
  cohortResults: CohortStudentResultSummary[];
}> {
  if (ctx.profile.role === 'admin') {
    return { studentOverview: null, cohortResults: [] };
  }

  if (ctx.profile.role === 'student') {
    const map = await fetchCoursesForStudents(ctx.reader, [ctx.userId]);
    const overview =
      map.get(ctx.userId)?.overview ??
      computeStudentAcademicOverview([], ctx.profile.required_credits, []);
    return { studentOverview: overview, cohortResults: [] };
  }

  const studentIds = await getScopedStudentIds(ctx);
  if (studentIds.length === 0) {
    return { studentOverview: null, cohortResults: [] };
  }

  const [courseMap, { data: profiles }, { data: studentProfiles }] = await Promise.all([
    fetchCoursesForStudents(ctx.reader, studentIds),
    ctx.reader.from('profiles').select('id, full_name').in('id', studentIds),
    ctx.reader
      .from('student_profiles')
      .select('user_id, matric_no, programme, level, admission_session, required_credits')
      .in('user_id', studentIds)
      .then((res) =>
        res.error
          ? ctx.reader
              .from('student_profiles')
              .select('user_id, matric_no, programme, level, admission_session')
              .in('user_id', studentIds)
          : res
      ),
  ]);

  const nameMap = new Map<string, string>();
  for (const p of profiles ?? []) nameMap.set(p.id, p.full_name);

  const cohortResults: CohortStudentResultSummary[] = (
    (studentProfiles ?? []) as Array<{
      user_id: string;
      matric_no: string;
      programme: string;
      level: number;
      admission_session: string;
      required_credits?: number;
    }>
  )
    .map((sp) => {
      const stats = courseMap.get(sp.user_id);
      const ov = stats?.overview;
      const cgpa = ov?.cgpa ?? null;
      const classification = getDegreeClassification(cgpa);
      return {
        user_id: sp.user_id,
        matric_no: sp.matric_no,
        full_name: nameMap.get(sp.user_id) || 'LASU Student',
        programme: sp.programme,
        level: sp.level,
        admission_session: sp.admission_session,
        cgpa,
        cgpa_delta: ov?.cgpa_delta ?? null,
        cgpa_trend: ov?.cgpa_trend ?? 'none',
        trend_label: ov?.trend_label ?? 'Awaiting history',
        trend_severity: ov?.trend_severity ?? 'neutral',
        trend_summary:
          ov?.trend_summary ??
          'Upload at least two semester transcripts to unlock trend detection.',
        degree_class: ov?.degree_class ?? classification.label,
        is_at_risk: ov?.is_at_risk ?? false,
        last_semester_gpa: ov?.last_semester_gpa ?? null,
        credits_earned: ov?.credits_earned ?? 0,
        credits_required: ov?.credits_required ?? sp.required_credits ?? 120,
        courses_passed: ov?.courses_passed ?? 0,
        carryovers: ov?.carryover_count ?? 0,
        submissions_count: stats?.submissionsCount ?? 0,
        semesters: ov?.semesters ?? [],
      };
    })
    .sort((a, b) => a.matric_no.localeCompare(b.matric_no));

  return { studentOverview: null, cohortResults };
}

export async function resolveAdvisorIdForStudent(
  ctx: AuthenticatedPortalContext,
  studentId: string
): Promise<string | null> {
  const [{ data: sp }, { data: prof }] = await Promise.all([
    ctx.reader
      .from('student_profiles')
      .select('level, assigned_advisor_id')
      .eq('user_id', studentId)
      .maybeSingle()
      .then((res) => (res.error ? { data: null } : res)),
    ctx.reader
      .from('profiles')
      .select('department_id')
      .eq('id', studentId)
      .maybeSingle(),
  ]);

  if (!sp) return null;
  const resolved = await resolveAssignedAdvisorForStudent(
    ctx.reader,
    prof?.department_id ?? ctx.departmentId,
    sp.level,
    sp.assigned_advisor_id
  );
  return resolved.advisorId;
}

export async function getAdvisingMeetings(
  ctx: AuthenticatedPortalContext
): Promise<AdvisingMeeting[]> {
  if (ctx.profile.role === 'admin') {
    return [];
  }

  let rows: Array<{
    id: string;
    student_id: string;
    advisor_id: string;
    requested_by: string;
    title: string;
    agenda: string | null;
    meeting_mode: 'in_person' | 'virtual';
    location_or_link: string | null;
    scheduled_for: string;
    duration_minutes: number;
    status: 'requested' | 'confirmed' | 'rescheduled' | 'completed' | 'cancelled';
    response_note: string | null;
    target_type?: 'individual' | 'department';
    department_id?: string | null;
    target_level?: number | null;
    batch_id?: string | null;
    created_at: string;
    updated_at: string;
  }> = [];

  if (ctx.profile.role === 'student') {
    const { data } = await ctx.reader
      .from('advising_meetings')
      .select('*')
      .eq('student_id', ctx.userId)
      .order('scheduled_for', { ascending: true });
    rows = data ?? [];
  } else if (ctx.profile.role === 'lecturer') {
    const { data } = await ctx.reader
      .from('advising_meetings')
      .select('*')
      .or(`advisor_id.eq.${ctx.userId},requested_by.eq.${ctx.userId}`)
      .order('scheduled_for', { ascending: true });
    rows = data ?? [];
  } else {
    const { data } = await ctx.reader
      .from('advising_meetings')
      .select('*')
      .order('scheduled_for', { ascending: true })
      .limit(200);
    rows = data ?? [];
  }

  if (rows.length === 0) {
    return [];
  }

  let scopedRows = rows;
  if (ctx.profile.role === 'hod' || ctx.profile.role === 'dean') {
    const allowedIds = new Set(await getScopedStudentIds(ctx));
    scopedRows = rows.filter(
      (r) =>
        allowedIds.has(r.student_id) ||
        r.advisor_id === ctx.userId ||
        r.requested_by === ctx.userId
    );
  }

  // For staff views, collapse bulk department/cohort broadcasts by batch_id so 1 entry represents the batch
  const batchCounts = new Map<string, number>();
  const collapsedRows: typeof scopedRows = [];
  const seenBatches = new Set<string>();

  for (const r of scopedRows) {
    if (r.batch_id) {
      batchCounts.set(r.batch_id, (batchCounts.get(r.batch_id) ?? 0) + 1);
    }
  }

  for (const r of scopedRows) {
    if (ctx.profile.role !== 'student' && r.target_type === 'department' && r.batch_id) {
      if (seenBatches.has(r.batch_id)) continue;
      seenBatches.add(r.batch_id);
    }
    collapsedRows.push(r);
  }

  const userIds = Array.from(
    new Set(collapsedRows.flatMap((r) => [r.student_id, r.advisor_id, r.requested_by]))
  );
  const studentIds = Array.from(new Set(collapsedRows.map((r) => r.student_id)));
  const deptIds = Array.from(
    new Set(collapsedRows.map((r) => r.department_id).filter((d): d is string => Boolean(d)))
  );

  const [{ data: profiles }, { data: studentProfiles }, { data: depts }] =
    await Promise.all([
      userIds.length > 0
        ? ctx.reader
            .from('profiles')
            .select('id, full_name, staff_id')
            .in('id', userIds)
        : Promise.resolve({ data: [] }),
      studentIds.length > 0
        ? ctx.reader
            .from('student_profiles')
            .select('user_id, matric_no')
            .in('user_id', studentIds)
        : Promise.resolve({ data: [] }),
      deptIds.length > 0
        ? ctx.reader
            .from('departments')
            .select('id, name')
            .in('id', deptIds)
        : Promise.resolve({ data: [] }),
    ]);

  const profileMap = new Map((profiles ?? []).map((p) => [p.id, p]));
  const matricMap = new Map(
    (studentProfiles ?? []).map((sp) => [sp.user_id, sp.matric_no])
  );
  const deptMap = new Map((depts ?? []).map((d) => [d.id, d.name]));

  return collapsedRows.map((m) => {
    const recipientCount = m.batch_id ? batchCounts.get(m.batch_id) ?? 1 : 1;
    const deptName = m.department_id ? deptMap.get(m.department_id) ?? null : null;
    const organizer = profileMap.get(m.requested_by) ?? profileMap.get(m.advisor_id);
    return {
      id: m.id,
      student_id: m.student_id,
      advisor_id: m.advisor_id,
      requested_by: m.requested_by,
      title: m.title,
      agenda: m.agenda,
      meeting_mode: m.meeting_mode,
      location_or_link: m.location_or_link,
      scheduled_for: m.scheduled_for,
      duration_minutes: m.duration_minutes,
      status: m.status,
      response_note: m.response_note,
      target_type: m.target_type ?? 'individual',
      department_id: m.department_id ?? null,
      department_name: deptName,
      target_level: m.target_level ?? null,
      batch_id: m.batch_id ?? null,
      recipient_count: recipientCount,
      created_at: m.created_at,
      updated_at: m.updated_at,
      student_name:
        m.target_type === 'department' && ctx.profile.role !== 'student'
          ? `${deptName || 'Department'}${m.target_level ? ` · ${m.target_level}L` : ' (All levels)'} · ${recipientCount} student${recipientCount === 1 ? '' : 's'}`
          : profileMap.get(m.student_id)?.full_name ?? 'Student',
      student_matric:
        m.target_type === 'department' && ctx.profile.role !== 'student'
          ? null
          : matricMap.get(m.student_id) ?? null,
      advisor_name: organizer?.full_name ?? 'Level Advisor',
      advisor_staff_id: organizer?.staff_id ?? null,
      is_requester: m.requested_by === ctx.userId,
    };
  });
}

export async function getHodCohortManagementData(
  ctx: AuthenticatedPortalContext,
  preloadedCohortResults?: CohortStudentResultSummary[]
): Promise<{
  levels: CohortLevelRow[];
  advisors: CohortAdvisorOption[];
  classCoverage: CoverageClassRow[];
  lecturerRoster: CoverageLecturerRow[];
  lecturerPerformance: HodLecturerPerformanceRow[];
  departmentName: string | null;
}> {
  if (ctx.profile.role !== 'hod' || !ctx.departmentId) {
    return {
      levels: [],
      advisors: [],
      classCoverage: [],
      lecturerRoster: [],
      lecturerPerformance: [],
      departmentName: ctx.profile.department,
    };
  }

  const [deptRes, classesRes, studentsRes, advisorsRes, assignmentsRes] =
    await Promise.all([
      ctx.reader
        .from('departments')
        .select('id, name, code')
        .eq('id', ctx.departmentId)
        .maybeSingle(),
      ctx.reader
        .from('department_classes')
        .select('level, is_active')
        .eq('department_id', ctx.departmentId)
        .eq('is_active', true)
        .then((res) => (res.error ? { data: null } : res)),
      ctx.reader
        .from('profiles')
        .select('id')
        .eq('role', 'student')
        .eq('department_id', ctx.departmentId),
      ctx.reader
        .from('profiles')
        .select('id, full_name, staff_id, email, role')
        .eq('department_id', ctx.departmentId)
        .eq('role', 'lecturer'),
      ctx.reader
        .from('adviser_assignments')
        .select('lecturer_id, level, admission_session, starts_at')
        .eq('department_id', ctx.departmentId)
        .is('ends_at', null)
        .order('starts_at', { ascending: false }),
    ]);

  const studentIds = (studentsRes.data ?? []).map((s) => s.id);
  const { data: studentRows } =
    studentIds.length > 0
      ? await ctx.reader
          .from('student_profiles')
          .select('user_id, level, admission_session, assigned_advisor_id')
          .in('user_id', studentIds)
      : { data: [] };

  const advisorMap = new Map(
    (advisorsRes.data ?? []).map((a) => [a.id, a])
  );

  // Map active assignment by level
  const levelAdvisorId = new Map<number, string>();
  for (const a of assignmentsRes.data ?? []) {
    if (!levelAdvisorId.has(a.level)) {
      levelAdvisorId.set(a.level, a.lecturer_id);
    }
  }

  // Group all department students by level (100L–400L)
  const activeLevels =
    classesRes.data && classesRes.data.length > 0
      ? Array.from(new Set(classesRes.data.map((c) => c.level).filter((lvl) => lvl <= 400)))
      : [100, 200, 300, 400];

  const levelBuckets = new Map<
    number,
    { count: number; sessions: Set<string>; explicitAdvisors: Set<string> }
  >();
  for (const baseLevel of activeLevels) {
    levelBuckets.set(baseLevel, {
      count: 0,
      sessions: new Set<string>(),
      explicitAdvisors: new Set<string>(),
    });
  }

  const studentLevelLookup = new Map<string, number>();
  for (const st of studentRows ?? []) {
    studentLevelLookup.set(st.user_id, st.level);
    const bucket = levelBuckets.get(st.level) ?? {
      count: 0,
      sessions: new Set<string>(),
      explicitAdvisors: new Set<string>(),
    };
    bucket.count += 1;
    if (st.admission_session) bucket.sessions.add(st.admission_session);
    if (st.assigned_advisor_id) bucket.explicitAdvisors.add(st.assigned_advisor_id);
    levelBuckets.set(st.level, bucket);

    if (!levelAdvisorId.has(st.level) && st.assigned_advisor_id) {
      levelAdvisorId.set(st.level, st.assigned_advisor_id);
    }
  }

  const advisorStudentCounts = new Map<string, number>();
  const advisorAssignedLevels = new Map<string, number[]>();

  const levels: CohortLevelRow[] = Array.from(levelBuckets.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([level, bucket]) => {
      const advId = levelAdvisorId.get(level) ?? null;
      const adv = advId ? advisorMap.get(advId) : undefined;
      if (advId) {
        advisorStudentCounts.set(
          advId,
          (advisorStudentCounts.get(advId) ?? 0) + bucket.count
        );
        const existingLevels = advisorAssignedLevels.get(advId) ?? [];
        if (!existingLevels.includes(level)) existingLevels.push(level);
        advisorAssignedLevels.set(advId, existingLevels);
      }

      return {
        level,
        student_count: bucket.count,
        admission_sessions: Array.from(bucket.sessions).sort(),
        current_advisor_id: adv?.id ?? null,
        current_advisor_name: adv?.full_name ?? null,
        current_advisor_staff_id: adv?.staff_id ?? null,
      };
    });

  const deptName = deptRes.data?.name ?? ctx.profile.department ?? 'Department';
  const deptCode = deptRes.data?.code ?? 'DEPT';

  const classCoverage: CoverageClassRow[] = levels.map((row) => ({
    department_id: ctx.departmentId as string,
    department_name: deptName,
    department_code: deptCode,
    level: row.level,
    student_count: row.student_count,
    assigned: Boolean(row.current_advisor_id),
    advisor_id: row.current_advisor_id,
    advisor_name: row.current_advisor_name,
    advisor_staff_id: row.current_advisor_staff_id,
  }));

  const advisors: CohortAdvisorOption[] = (advisorsRes.data ?? [])
    .filter((a) => Boolean(a.staff_id))
    .map((a) => ({
      id: a.id,
      staff_id: a.staff_id as string,
      full_name: a.full_name,
      role: a.role,
      email: a.email,
      department: deptName,
      assigned_levels: (advisorAssignedLevels.get(a.id) ?? []).sort((x, y) => x - y),
      assigned_students: advisorStudentCounts.get(a.id) ?? 0,
    }))
    .sort((a, b) => a.full_name.localeCompare(b.full_name));

  const lecturerRoster: CoverageLecturerRow[] = (advisorsRes.data ?? [])
    .filter((a) => a.role === 'lecturer')
    .map((a) => {
      const assignedLvls = (advisorAssignedLevels.get(a.id) ?? []).sort((x, y) => x - y);
      return {
        id: a.id,
        full_name: a.full_name,
        staff_id: a.staff_id,
        email: a.email,
        department_id: ctx.departmentId,
        department_name: deptName,
        assigned_levels: assignedLvls,
        assigned_students: advisorStudentCounts.get(a.id) ?? 0,
        is_assigned: assignedLvls.length > 0,
      };
    })
    .sort((a, b) => a.full_name.localeCompare(b.full_name));

  // Build per-lecturer student exam & pass-rate metrics across the department
  const cohortResults =
    preloadedCohortResults ?? (await getResultsPageData(ctx)).cohortResults;
  const studentResultMap = new Map(cohortResults.map((s) => [s.user_id, s]));

  const lecturerPerformance: HodLecturerPerformanceRow[] = (advisorsRes.data ?? [])
    .filter((a) => a.role === 'lecturer' && Boolean(a.staff_id))
    .map((a) => {
      const assignedLvls = (advisorAssignedLevels.get(a.id) ?? []).sort((x, y) => x - y);
      const assignedSet = new Set(assignedLvls);
      const matchingStudentIds = new Set<string>();

      for (const st of studentRows ?? []) {
        if (assignedSet.has(st.level) || st.assigned_advisor_id === a.id) {
          matchingStudentIds.add(st.user_id);
        }
      }

      let gradedStudents = 0;
      let cgpaSum = 0;
      let atRiskCount = 0;
      let coursesPassed = 0;
      let coursesTaken = 0;

      for (const sid of matchingStudentIds) {
        const res = studentResultMap.get(sid);
        if (!res) continue;
        coursesPassed += res.courses_passed;
        coursesTaken += res.courses_passed + res.carryovers;
        if (res.cgpa !== null) {
          gradedStudents += 1;
          cgpaSum += res.cgpa;
          if (res.is_at_risk) atRiskCount += 1;
        }
      }

      return {
        id: a.id,
        full_name: a.full_name,
        staff_id: a.staff_id as string,
        email: a.email,
        assigned_levels: assignedLvls,
        student_count: matchingStudentIds.size,
        graded_students: gradedStudents,
        courses_taken: coursesTaken,
        courses_passed: coursesPassed,
        pass_rate:
          coursesTaken > 0 ? Math.round((coursesPassed / coursesTaken) * 100) : null,
        avg_cgpa:
          gradedStudents > 0 ? Number((cgpaSum / gradedStudents).toFixed(2)) : null,
        at_risk_count: atRiskCount,
      };
    })
    .sort((a, b) => a.full_name.localeCompare(b.full_name));

  return {
    levels,
    advisors,
    classCoverage,
    lecturerRoster,
    lecturerPerformance,
    departmentName: deptName,
  };
}

export async function getStudentResultScans(
  ctx: AuthenticatedPortalContext,
  studentId?: string
): Promise<ResultScanLog[]> {
  if (ctx.profile.role === 'admin') return [];
  const targetId = studentId ?? ctx.userId;
  const { data, error } = await ctx.reader
    .from('result_scans')
    .select(
      'id, document_name, extracted_matric_no, matric_matched, validation_status, computed_gpa, fault_flags, anomalies, notifications_dispatched, created_at'
    )
    .eq('student_id', targetId)
    .order('created_at', { ascending: false })
    .limit(15);

  if (error || !data) return [];
  return data.map((row) => ({
    id: row.id,
    document_name: row.document_name,
    extracted_matric_no: row.extracted_matric_no,
    matric_matched: row.matric_matched,
    validation_status: row.validation_status,
    computed_gpa: row.computed_gpa !== null ? Number(row.computed_gpa) : null,
    faults: Array.isArray(row.fault_flags) ? (row.fault_flags as unknown as ResultScanFault[]) : [],
    anomalies: Array.isArray(row.anomalies) ? row.anomalies : [],
    notifications_dispatched: Boolean(row.notifications_dispatched),
    created_at: row.created_at,
  }));
}

export async function getAdminStaffManagementData(
  ctx: AuthenticatedPortalContext
): Promise<{
  currentUserId: string;
  stats: AdminStatsSummary;
  staff: StaffMemberRecord[];
  faculties: FacultyOption[];
  departments: DepartmentOption[];
  classes: DepartmentClassOption[];
}> {
  if (ctx.profile.role !== 'admin') {
    return {
      currentUserId: ctx.userId,
      stats: {
        students: 0,
        staff: 0,
        deans: 0,
        level_advisors: 0,
        unassigned_lecturers: 0,
        hods: 0,
        admins: 0,
        faculties: 0,
        departments: 0,
        classes: 0,
      },
      staff: [],
      faculties: [],
      departments: [],
      classes: [],
    };
  }

  const [
    staffRes,
    studentsCountRes,
    deptsRes,
    facsRes,
    assignmentsRes,
    classesRes,
    studentProfilesRes,
  ] = await Promise.all([
    ctx.reader
      .from('profiles')
      .select('id, full_name, email, staff_id, role, department_id, faculty_id, created_at')
      .in('role', ['lecturer', 'hod', 'dean', 'admin'])
      .order('created_at', { ascending: false }),
    ctx.reader
      .from('profiles')
      .select('id, department_id')
      .eq('role', 'student'),
    ctx.reader
      .from('departments')
      .select('id, name, code, faculty_id')
      .order('name', { ascending: true }),
    ctx.reader
      .from('faculties')
      .select('id, name')
      .order('name', { ascending: true }),
    ctx.reader
      .from('adviser_assignments')
      .select('lecturer_id, department_id, level')
      .is('ends_at', null),
    ctx.reader
      .from('department_classes')
      .select('id, department_id, level, is_active')
      .order('level', { ascending: true })
      .then((res) => (res.error ? { data: null } : res)),
    ctx.reader.from('student_profiles').select('user_id, level'),
  ]);

  const deptMap = new Map((deptsRes.data ?? []).map((d) => [d.id, d]));
  const facMap = new Map((facsRes.data ?? []).map((f) => [f.id, f.name]));
  const staffNameMap = new Map((staffRes.data ?? []).map((s) => [s.id, s.full_name]));

  // Active cohort level assignments per lecturer and per (department_id, level)
  const lecturerLevelsMap = new Map<string, number[]>();
  const classAdvisorMap = new Map<string, string>();

  for (const a of assignmentsRes.data ?? []) {
    const existing = lecturerLevelsMap.get(a.lecturer_id) ?? [];
    if (!existing.includes(a.level)) existing.push(a.level);
    lecturerLevelsMap.set(a.lecturer_id, existing);

    const key = `${a.department_id}:${a.level}`;
    if (!classAdvisorMap.has(key)) {
      classAdvisorMap.set(key, a.lecturer_id);
    }
  }

  // Student counts per (department_id, level)
  const studentDeptMap = new Map(
    (studentsCountRes.data ?? []).map((s) => [s.id, s.department_id])
  );
  const classStudentCounts = new Map<string, number>();
  for (const sp of studentProfilesRes.data ?? []) {
    const dId = studentDeptMap.get(sp.user_id);
    if (!dId) continue;
    const key = `${dId}:${sp.level}`;
    classStudentCounts.set(key, (classStudentCounts.get(key) ?? 0) + 1);
  }

  const classes: DepartmentClassOption[] = [];
  if (classesRes.data && classesRes.data.length > 0) {
    for (const c of classesRes.data) {
      if (c.level > 400) continue;
      const dept = deptMap.get(c.department_id);
      if (!dept) continue;
      const advId = classAdvisorMap.get(`${c.department_id}:${c.level}`) ?? null;
      classes.push({
        id: c.id,
        department_id: c.department_id,
        department_name: dept.name,
        department_code: dept.code,
        faculty_id: dept.faculty_id,
        faculty_name: facMap.get(dept.faculty_id) ?? 'Faculty',
        level: c.level,
        is_active: c.is_active,
        assigned_advisor_id: advId,
        assigned_advisor_name: advId ? staffNameMap.get(advId) ?? null : null,
        student_count: classStudentCounts.get(`${c.department_id}:${c.level}`) ?? 0,
      });
    }
  } else {
    for (const dept of deptsRes.data ?? []) {
      for (const level of [100, 200, 300, 400]) {
        const advId = classAdvisorMap.get(`${dept.id}:${level}`) ?? null;
        classes.push({
          id: `${dept.id}-${level}`,
          department_id: dept.id,
          department_name: dept.name,
          department_code: dept.code,
          faculty_id: dept.faculty_id,
          faculty_name: facMap.get(dept.faculty_id) ?? 'Faculty',
          level,
          is_active: true,
          assigned_advisor_id: advId,
          assigned_advisor_name: advId ? staffNameMap.get(advId) ?? null : null,
          student_count: classStudentCounts.get(`${dept.id}:${level}`) ?? 0,
        });
      }
    }
  }

  classes.sort((a, b) =>
    a.department_name !== b.department_name
      ? a.department_name.localeCompare(b.department_name)
      : a.level - b.level
  );

  const staff: StaffMemberRecord[] = (staffRes.data ?? []).map((row) => {
    const deptName = row.department_id ? deptMap.get(row.department_id)?.name ?? null : null;
    const facName = row.faculty_id ? facMap.get(row.faculty_id) ?? null : null;
    const assignedLevels = (lecturerLevelsMap.get(row.id) ?? []).sort((x, y) => x - y);

    let advisorPosition: StaffPositionFilter = row.role as StaffPositionFilter;
    if (row.role === 'lecturer') {
      advisorPosition = assignedLevels.length > 0 ? 'level_advisor' : 'unassigned_lecturer';
    }

    let assignedClassLabel = 'University-wide';
    if (row.role === 'lecturer') {
      if (assignedLevels.length > 0) {
        assignedClassLabel = `${deptName || 'Department'} · ${assignedLevels
          .map((l) => `${l}L`)
          .join(', ')}`;
      } else {
        assignedClassLabel = `${deptName || 'Department'} · Unassigned`;
      }
    } else if (row.role === 'hod') {
      assignedClassLabel = `${deptName || 'Department'} (All levels)`;
    } else if (row.role === 'dean') {
      assignedClassLabel = facName || 'Assigned Faculty';
    }

    return {
      id: row.id,
      full_name: row.full_name,
      email: row.email || '',
      staff_id: row.staff_id || '',
      role: row.role as Exclude<Role, 'student'>,
      advisor_position: advisorPosition,
      department_id: row.department_id,
      department_name: deptName,
      faculty_id: row.faculty_id,
      faculty_name: facName,
      assigned_levels: assignedLevels,
      assigned_class_label: assignedClassLabel,
      created_at: row.created_at,
    };
  });

  const deansCount = staff.filter((s) => s.role === 'dean').length;
  const hodsCount = staff.filter((s) => s.role === 'hod').length;
  const levelAdvisorsCount = staff.filter(
    (s) => s.advisor_position === 'level_advisor'
  ).length;
  const unassignedLecturersCount = staff.filter(
    (s) => s.advisor_position === 'unassigned_lecturer'
  ).length;
  const adminsCount = staff.filter((s) => s.role === 'admin').length;

  const stats: AdminStatsSummary = {
    students: (studentsCountRes.data ?? []).length,
    staff: staff.length,
    deans: deansCount,
    level_advisors: levelAdvisorsCount,
    unassigned_lecturers: unassignedLecturersCount,
    hods: hodsCount,
    admins: adminsCount,
    faculties: (facsRes.data ?? []).length,
    departments: (deptsRes.data ?? []).length,
    classes: classes.filter((c) => c.is_active).length,
  };

  return {
    currentUserId: ctx.userId,
    stats,
    staff,
    faculties: facsRes.data ?? [],
    departments: deptsRes.data ?? [],
    classes,
  };
}

export async function getDeanDashboardData(
  ctx: AuthenticatedPortalContext
): Promise<{
  summary: DeanDashboardSummary;
  riskBreakdown: DeanDepartmentRiskRow[];
  scopedDepartments: ScopedDepartmentOption[];
  classCoverage: CoverageClassRow[];
  lecturerRoster: CoverageLecturerRow[];
  departmentCards: DeanDepartmentOverviewRow[];
  departmentStudents: DeanDepartmentStudentRow[];
}> {
  const emptySummary: DeanDashboardSummary = {
    faculty_id: ctx.facultyId,
    faculty_name: ctx.profile.faculty,
    department_count: 0,
    total_level_advisors: 0,
    assigned_classes: 0,
    unassigned_classes: 0,
    unassigned_lecturers: 0,
    departments_without_advisor: 0,
    departments_at_risk: 0,
    total_students: 0,
  };

  if (ctx.profile.role !== 'dean' || !ctx.facultyId) {
    return {
      summary: emptySummary,
      riskBreakdown: [],
      scopedDepartments: [],
      classCoverage: [],
      lecturerRoster: [],
      departmentCards: [],
      departmentStudents: [],
    };
  }

  const [facRes, deptsRes, hodsRes, lecturersRes, studentsRes] = await Promise.all([
    ctx.reader.from('faculties').select('id, name').eq('id', ctx.facultyId).maybeSingle(),
    ctx.reader
      .from('departments')
      .select('id, name, code, faculty_id')
      .eq('faculty_id', ctx.facultyId)
      .order('name', { ascending: true }),
    ctx.reader
      .from('profiles')
      .select('id, full_name, staff_id, email, department_id')
      .eq('faculty_id', ctx.facultyId)
      .eq('role', 'hod'),
    ctx.reader
      .from('profiles')
      .select('id, full_name, staff_id, email, department_id')
      .eq('faculty_id', ctx.facultyId)
      .eq('role', 'lecturer'),
    ctx.reader
      .from('profiles')
      .select('id, full_name, department_id')
      .eq('faculty_id', ctx.facultyId)
      .eq('role', 'student'),
  ]);

  const departments = deptsRes.data ?? [];
  const deptMap = new Map(departments.map((d) => [d.id, d]));
  const deptIds = departments.map((d) => d.id);
  const studentIds = (studentsRes.data ?? []).map((s) => s.id);

  const [classesRes, assignmentsRes, studentProfilesRes, courseMap] = await Promise.all([
    deptIds.length > 0
      ? ctx.reader
          .from('department_classes')
          .select('department_id, level, is_active')
          .in('department_id', deptIds)
          .eq('is_active', true)
          .then((res) => (res.error ? { data: null } : res))
      : Promise.resolve({ data: null }),
    deptIds.length > 0
      ? ctx.reader
          .from('adviser_assignments')
          .select('lecturer_id, department_id, level')
          .in('department_id', deptIds)
          .is('ends_at', null)
      : Promise.resolve({ data: [] }),
    studentIds.length > 0
      ? ctx.reader
          .from('student_profiles')
          .select('user_id, matric_no, level, assigned_advisor_id')
          .in('user_id', studentIds)
      : Promise.resolve({ data: [] }),
    fetchCoursesForStudents(ctx.reader, studentIds),
  ]);

  const lecturerMap = new Map((lecturersRes.data ?? []).map((l) => [l.id, l]));
  const hodByDept = new Map<string, NonNullable<typeof hodsRes.data>[number]>();
  for (const h of hodsRes.data ?? []) {
    if (h.department_id && !hodByDept.has(h.department_id)) {
      hodByDept.set(h.department_id, h);
    }
  }

  const activeAdvisorByClass = new Map<string, string>();
  const activeAdvisorIds = new Set<string>();
  const advisorsPerDept = new Map<string, Set<string>>();
  const lecturerLevelsMap = new Map<string, number[]>();

  for (const a of assignmentsRes.data ?? []) {
    if (a.level > 400) continue;
    const lec = lecturerMap.get(a.lecturer_id);
    if (!lec || lec.department_id !== a.department_id) continue;

    activeAdvisorIds.add(a.lecturer_id);
    activeAdvisorByClass.set(`${a.department_id}:${a.level}`, a.lecturer_id);
    const set = advisorsPerDept.get(a.department_id) ?? new Set<string>();
    set.add(a.lecturer_id);
    advisorsPerDept.set(a.department_id, set);

    const lvls = lecturerLevelsMap.get(a.lecturer_id) ?? [];
    if (!lvls.includes(a.level)) lvls.push(a.level);
    lecturerLevelsMap.set(a.lecturer_id, lvls);
  }

  const levelsByDept = new Map<string, number[]>();
  if (classesRes.data && classesRes.data.length > 0) {
    for (const c of classesRes.data) {
      if (c.level > 400) continue;
      const list = levelsByDept.get(c.department_id) ?? [];
      if (!list.includes(c.level)) list.push(c.level);
      levelsByDept.set(c.department_id, list);
    }
  }
  for (const d of departments) {
    if (!levelsByDept.has(d.id)) {
      levelsByDept.set(d.id, [100, 200, 300, 400]);
    }
  }

  const studentInfoMap = new Map(
    (studentsRes.data ?? []).map((s) => [s.id, s])
  );
  const studentsInDept = new Map<string, string[]>();
  for (const s of studentsRes.data ?? []) {
    if (!s.department_id) continue;
    const list = studentsInDept.get(s.department_id) ?? [];
    list.push(s.id);
    studentsInDept.set(s.department_id, list);
  }

  const studentProfileMap = new Map(
    (studentProfilesRes.data ?? []).map((sp) => [
      sp.user_id,
      { ...sp, level: Math.min(400, sp.level) },
    ])
  );

  const classStudentCounts = new Map<string, number>();
  for (const [sid, sp] of studentProfileMap.entries()) {
    const dId = studentInfoMap.get(sid)?.department_id;
    if (!dId) continue;
    const lvls = levelsByDept.get(dId) ?? [];
    if (!lvls.includes(sp.level)) {
      lvls.push(sp.level);
      levelsByDept.set(dId, lvls);
    }
    const key = `${dId}:${sp.level}`;
    classStudentCounts.set(key, (classStudentCounts.get(key) ?? 0) + 1);
  }

  let assignedClasses = 0;
  let unassignedClasses = 0;
  let departmentsWithoutAdvisor = 0;
  const assignedCountByDept = new Map<string, number>();
  const totalCountByDept = new Map<string, number>();
  const unassignedLevelsByDept = new Map<string, number[]>();
  const classCoverage: CoverageClassRow[] = [];

  for (const d of departments) {
    const lvls = (levelsByDept.get(d.id) ?? [100, 200, 300, 400]).sort(
      (a, b) => a - b
    );
    const unassignedForDept: number[] = [];
    let deptAssigned = 0;

    for (const lvl of lvls) {
      const advId = activeAdvisorByClass.get(`${d.id}:${lvl}`) ?? null;
      const adv = advId ? lecturerMap.get(advId) : undefined;
      if (advId) {
        assignedClasses += 1;
        deptAssigned += 1;
      } else {
        unassignedClasses += 1;
        unassignedForDept.push(lvl);
      }
      classCoverage.push({
        department_id: d.id,
        department_name: d.name,
        department_code: d.code,
        level: lvl,
        student_count: classStudentCounts.get(`${d.id}:${lvl}`) ?? 0,
        assigned: Boolean(advId),
        advisor_id: advId,
        advisor_name: adv?.full_name ?? null,
        advisor_staff_id: adv?.staff_id ?? null,
      });
    }

    assignedCountByDept.set(d.id, deptAssigned);
    totalCountByDept.set(d.id, lvls.length);
    unassignedLevelsByDept.set(d.id, unassignedForDept);
    if ((advisorsPerDept.get(d.id)?.size ?? 0) === 0 || unassignedForDept.length === lvls.length) {
      departmentsWithoutAdvisor += 1;
    }
  }

  const advisorStudentCounts = new Map<string, number>();
  for (const cc of classCoverage) {
    if (cc.advisor_id) {
      advisorStudentCounts.set(
        cc.advisor_id,
        (advisorStudentCounts.get(cc.advisor_id) ?? 0) + cc.student_count
      );
    }
  }

  const lecturerRoster: CoverageLecturerRow[] = (lecturersRes.data ?? [])
    .map((l) => {
      const assignedLvls = (lecturerLevelsMap.get(l.id) ?? []).sort((x, y) => x - y);
      const dept = l.department_id ? deptMap.get(l.department_id) : undefined;
      return {
        id: l.id,
        full_name: l.full_name,
        staff_id: l.staff_id,
        email: l.email,
        department_id: l.department_id,
        department_name: dept?.name ?? null,
        assigned_levels: assignedLvls,
        assigned_students: advisorStudentCounts.get(l.id) ?? 0,
        is_assigned: activeAdvisorIds.has(l.id),
      };
    })
    .sort((a, b) => a.full_name.localeCompare(b.full_name));

  const unassignedLecturers = lecturerRoster.filter((l) => !l.is_assigned).length;

  const riskBreakdown: DeanDepartmentRiskRow[] = [];
  const departmentCards: DeanDepartmentOverviewRow[] = [];
  const departmentStudents: DeanDepartmentStudentRow[] = [];

  for (const d of departments) {
    const deptStudentIds = studentsInDept.get(d.id) ?? [];
    const deptLecturers = lecturerRoster.filter((l) => l.department_id === d.id);
    const deptAssignedLecs = deptLecturers.filter((l) => l.is_assigned).length;
    const hod = hodByDept.get(d.id);

    let gradedCount = 0;
    let cgpaSum = 0;
    let atRiskCount = 0;
    let carryoverTotal = 0;
    let lowestCgpa: number | null = null;

    for (const sid of deptStudentIds) {
      const stProfile = studentInfoMap.get(sid);
      const sp = studentProfileMap.get(sid);
      const level = sp?.level ?? 100;
      const cohortAdvisorId = activeAdvisorByClass.get(`${d.id}:${level}`) ?? null;
      const validExplicitAdvisor =
        sp?.assigned_advisor_id &&
        lecturerMap.get(sp.assigned_advisor_id)?.department_id === d.id
          ? sp.assigned_advisor_id
          : null;
      const advisorId = validExplicitAdvisor ?? cohortAdvisorId;
      const advisor = advisorId ? lecturerMap.get(advisorId) : undefined;

      const ov = courseMap.get(sid)?.overview;
      const cgpa = ov?.cgpa ?? null;
      const classification = getDegreeClassification(cgpa);

      if (ov) {
        carryoverTotal += ov.carryover_count;
        if (cgpa !== null) {
          gradedCount += 1;
          cgpaSum += cgpa;
          if (cgpa < AT_RISK_CGPA_CUTOFF) {
            atRiskCount += 1;
          }
          if (lowestCgpa === null || cgpa < lowestCgpa) {
            lowestCgpa = cgpa;
          }
        }
      }

      departmentStudents.push({
        user_id: sid,
        full_name: stProfile?.full_name || 'LASU Student',
        matric_no: sp?.matric_no || '—',
        department_id: d.id,
        department_name: d.name,
        department_code: d.code,
        level,
        cgpa,
        cgpa_delta: ov?.cgpa_delta ?? null,
        degree_class: ov?.degree_class ?? classification.label,
        is_at_risk: ov?.is_at_risk ?? false,
        carryovers: ov?.carryover_count ?? 0,
        courses_passed: ov?.courses_passed ?? 0,
        advisor_id: advisorId,
        advisor_name: advisor?.full_name ?? null,
      });
    }

    const avgCgpa = gradedCount > 0 ? Number((cgpaSum / gradedCount).toFixed(2)) : null;
    const avgBelowCutoff = avgCgpa !== null && avgCgpa < AT_RISK_CGPA_CUTOFF;
    if (atRiskCount > 0 || avgBelowCutoff) {
      const reasons: string[] = [];
      if (avgBelowCutoff && avgCgpa !== null) {
        reasons.push(`Dept average CGPA (${avgCgpa.toFixed(2)}) is below 2.40`);
      }
      if (atRiskCount > 0) {
        reasons.push(
          `${atRiskCount} student${atRiskCount === 1 ? '' : 's'} below 2.40 CGPA`
        );
      }
      riskBreakdown.push({
        department_id: d.id,
        department_name: d.name,
        department_code: d.code,
        student_count: deptStudentIds.length,
        graded_count: gradedCount,
        avg_cgpa: avgCgpa,
        at_risk_count: atRiskCount,
        carryover_total: carryoverTotal,
        lowest_cgpa: lowestCgpa,
        unassigned_levels: unassignedLevelsByDept.get(d.id) ?? [],
        risk_reasons: reasons,
      });
    }

    departmentCards.push({
      department_id: d.id,
      department_name: d.name,
      department_code: d.code,
      hod: hod
        ? {
            id: hod.id,
            full_name: hod.full_name,
            staff_id: hod.staff_id,
            email: hod.email,
          }
        : null,
      assigned_classes: assignedCountByDept.get(d.id) ?? 0,
      total_classes: totalCountByDept.get(d.id) ?? 4,
      unassigned_levels: unassignedLevelsByDept.get(d.id) ?? [],
      lecturer_count: deptLecturers.length,
      assigned_lecturers: deptAssignedLecs,
      unassigned_lecturers: deptLecturers.length - deptAssignedLecs,
      student_count: deptStudentIds.length,
      graded_count: gradedCount,
      avg_cgpa: avgCgpa,
      at_risk_count: atRiskCount,
      carryover_total: carryoverTotal,
    });
  }

  riskBreakdown.sort((a, b) => b.at_risk_count - a.at_risk_count);
  departmentStudents.sort((a, b) => {
    if (a.is_at_risk !== b.is_at_risk) return a.is_at_risk ? -1 : 1;
    if (a.department_name !== b.department_name) {
      return a.department_name.localeCompare(b.department_name);
    }
    return a.matric_no.localeCompare(b.matric_no);
  });

  const scopedDepartments: ScopedDepartmentOption[] = departments.map((d) => ({
    id: d.id,
    name: d.name,
    code: d.code,
    faculty_id: d.faculty_id,
    levels: (levelsByDept.get(d.id) ?? [100, 200, 300, 400]).sort((x, y) => x - y),
    student_count: (studentsInDept.get(d.id) ?? []).length,
  }));

  return {
    summary: {
      faculty_id: ctx.facultyId,
      faculty_name: facRes.data?.name ?? ctx.profile.faculty,
      department_count: departments.length,
      total_level_advisors: activeAdvisorIds.size,
      assigned_classes: assignedClasses,
      unassigned_classes: unassignedClasses,
      unassigned_lecturers: unassignedLecturers,
      departments_without_advisor: departmentsWithoutAdvisor,
      departments_at_risk: riskBreakdown.length,
      total_students: studentIds.length,
    },
    riskBreakdown,
    scopedDepartments,
    classCoverage,
    lecturerRoster,
    departmentCards,
    departmentStudents,
  };
}

export async function getScopedDepartmentsForMeetings(
  ctx: AuthenticatedPortalContext
): Promise<ScopedDepartmentOption[]> {
  if (ctx.profile.role === 'student' || ctx.profile.role === 'admin') {
    return [];
  }

  if (ctx.profile.role === 'dean' && ctx.facultyId) {
    const deanData = await getDeanDashboardData(ctx);
    return deanData.scopedDepartments;
  }

  if ((ctx.profile.role === 'hod' || ctx.profile.role === 'lecturer') && ctx.departmentId) {
    const [deptRes, classesRes, studentsRes] = await Promise.all([
      ctx.reader
        .from('departments')
        .select('id, name, code, faculty_id')
        .eq('id', ctx.departmentId)
        .maybeSingle(),
      ctx.reader
        .from('department_classes')
        .select('level')
        .eq('department_id', ctx.departmentId)
        .eq('is_active', true)
        .then((res) => (res.error ? { data: null } : res)),
      ctx.reader
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .eq('department_id', ctx.departmentId)
        .eq('role', 'student'),
    ]);

    if (!deptRes.data) return [];
    const levels =
      classesRes.data && classesRes.data.length > 0
        ? Array.from(
            new Set(classesRes.data.map((c) => c.level).filter((lvl) => lvl <= 400))
          ).sort((a, b) => a - b)
        : [100, 200, 300, 400];

    return [
      {
        id: deptRes.data.id,
        name: deptRes.data.name,
        code: deptRes.data.code,
        faculty_id: deptRes.data.faculty_id,
        levels,
        student_count: studentsRes.count ?? 0,
      },
    ];
  }

  return [];
}

export async function getDashboardOverviewData(
  ctx: AuthenticatedPortalContext
): Promise<{
  kpis: KpiCard[];
  studentOverview: StudentAcademicOverview | null;
  atRiskStudents: AtRiskStudentAlert[];
  cohortResults: CohortStudentResultSummary[];
  meetings: AdvisingMeeting[];
  advisingStudents: AdvisingStudentOption[];
  scopedDepartments: ScopedDepartmentOption[];
  recentScans: ResultScanLog[];
  adminData: {
    stats: AdminStatsSummary;
    staff: StaffMemberRecord[];
    faculties: FacultyOption[];
    departments: DepartmentOption[];
    classes: DepartmentClassOption[];
  } | null;
  deanData: {
    summary: DeanDashboardSummary;
    riskBreakdown: DeanDepartmentRiskRow[];
    classCoverage: CoverageClassRow[];
    lecturerRoster: CoverageLecturerRow[];
    departmentCards: DeanDepartmentOverviewRow[];
    departmentStudents: DeanDepartmentStudentRow[];
  } | null;
  hodCohorts: {
    levels: CohortLevelRow[];
    advisors: CohortAdvisorOption[];
    classCoverage: CoverageClassRow[];
    lecturerRoster: CoverageLecturerRow[];
    lecturerPerformance: HodLecturerPerformanceRow[];
  } | null;
}> {
  if (ctx.profile.role === 'admin') {
    const adminData = await getAdminStaffManagementData(ctx);
    return {
      kpis: [],
      studentOverview: null,
      atRiskStudents: [],
      cohortResults: [],
      meetings: [],
      advisingStudents: [],
      scopedDepartments: [],
      recentScans: [],
      adminData,
      deanData: null,
      hodCohorts: null,
    };
  }

  if (ctx.profile.role === 'dean') {
    const [deanResult, resultsData, meetings] = await Promise.all([
      getDeanDashboardData(ctx),
      getResultsPageData(ctx),
      getAdvisingMeetings(ctx),
    ]);

    const atRiskStudents: AtRiskStudentAlert[] = resultsData.cohortResults
      .filter((s): s is CohortStudentResultSummary & { cgpa: number } =>
        s.is_at_risk && s.cgpa !== null
      )
      .map((s) => ({
        user_id: s.user_id,
        full_name: s.full_name,
        matric_no: s.matric_no,
        programme: s.programme,
        level: s.level,
        cgpa: s.cgpa,
        cgpa_delta: s.cgpa_delta,
        degree_class: s.degree_class,
        carryovers: s.carryovers,
        last_semester_gpa: s.last_semester_gpa,
      }))
      .sort((a, b) => a.cgpa - b.cgpa);

    const advisingStudents: AdvisingStudentOption[] = resultsData.cohortResults.map((s) => ({
      user_id: s.user_id,
      full_name: s.full_name,
      matric_no: s.matric_no,
      level: s.level,
      cgpa: s.cgpa,
      is_at_risk: s.is_at_risk,
    }));

    return {
      kpis: [],
      studentOverview: null,
      atRiskStudents,
      cohortResults: resultsData.cohortResults,
      meetings,
      advisingStudents,
      scopedDepartments: deanResult.scopedDepartments,
      recentScans: [],
      adminData: null,
      deanData: {
        summary: deanResult.summary,
        riskBreakdown: deanResult.riskBreakdown,
        classCoverage: deanResult.classCoverage,
        lecturerRoster: deanResult.lecturerRoster,
        departmentCards: deanResult.departmentCards,
        departmentStudents: deanResult.departmentStudents,
      },
      hodCohorts: null,
    };
  }

  const [
    resultsData,
    meetings,
    activeAdvisorsRes,
    scopedDepartments,
    recentScans,
  ] = await Promise.all([
    getResultsPageData(ctx),
    getAdvisingMeetings(ctx),
    ctx.profile.role === 'hod' && ctx.departmentId
      ? ctx.reader
          .from('adviser_assignments')
          .select('lecturer_id')
          .eq('department_id', ctx.departmentId)
          .is('ends_at', null)
      : Promise.resolve({ data: [] }),
    getScopedDepartmentsForMeetings(ctx),
    ctx.profile.role === 'student'
      ? getStudentResultScans(ctx, ctx.userId)
      : Promise.resolve([]),
  ]);

  const hodCohortData =
    ctx.profile.role === 'hod'
      ? await getHodCohortManagementData(ctx, resultsData.cohortResults)
      : null;

  let kpis: KpiCard[];
  if (ctx.profile.role === 'student') {
    kpis = buildStudentKpis(
      resultsData.studentOverview ??
        computeStudentAcademicOverview([], ctx.profile.required_credits, [])
    );
  } else {
    const activeAdvisorsCount = new Set(
      (activeAdvisorsRes.data ?? []).map((a) => a.lecturer_id)
    ).size;
    kpis = buildCohortKpis(
      ctx.profile.role as 'lecturer' | 'hod',
      ctx.profile,
      resultsData.cohortResults,
      activeAdvisorsCount
    );
  }

  const atRiskStudents: AtRiskStudentAlert[] = resultsData.cohortResults
    .filter((s): s is CohortStudentResultSummary & { cgpa: number } =>
      s.is_at_risk && s.cgpa !== null
    )
    .map((s) => ({
      user_id: s.user_id,
      full_name: s.full_name,
      matric_no: s.matric_no,
      programme: s.programme,
      level: s.level,
      cgpa: s.cgpa,
      cgpa_delta: s.cgpa_delta,
      degree_class: s.degree_class,
      carryovers: s.carryovers,
      last_semester_gpa: s.last_semester_gpa,
    }))
    .sort((a, b) => a.cgpa - b.cgpa);

  const advisingStudents: AdvisingStudentOption[] = resultsData.cohortResults.map(
    (s) => ({
      user_id: s.user_id,
      full_name: s.full_name,
      matric_no: s.matric_no,
      level: s.level,
      cgpa: s.cgpa,
      is_at_risk: s.is_at_risk,
    })
  );

  return {
    kpis,
    studentOverview: resultsData.studentOverview,
    atRiskStudents,
    cohortResults: resultsData.cohortResults,
    meetings,
    advisingStudents,
    scopedDepartments,
    recentScans,
    adminData: null,
    deanData: null,
    hodCohorts: hodCohortData
      ? {
          levels: hodCohortData.levels,
          advisors: hodCohortData.advisors,
          classCoverage: hodCohortData.classCoverage,
          lecturerRoster: hodCohortData.lecturerRoster,
          lecturerPerformance: hodCohortData.lecturerPerformance,
        }
      : null,
  };
}

export async function tryReloadChatsSchema(
  ctx: AuthenticatedPortalContext
): Promise<void> {
  const client = ctx.service ?? ctx.supabase;
  try {
    await client.rpc('reload_pgrst_schema');
    await new Promise((resolve) => setTimeout(resolve, 150));
  } catch {
    // Ignore if RPC has not yet been deployed to the target Postgres instance
  }
}

export async function ensureActiveStudentAdvisorChat(
  ctx: AuthenticatedPortalContext,
  studentId: string,
  advisorId: string
): Promise<string | null> {
  const writer = ctx.service ?? ctx.supabase;
  const fallbackPartnerId = studentId === ctx.userId ? advisorId : studentId;

  let existingRes = await writer
    .from('chats')
    .select('id')
    .eq('student_id', studentId)
    .eq('advisor_id', advisorId)
    .eq('chat_kind', 'student_advisor')
    .eq('status', 'active')
    .maybeSingle();

  if (existingRes.error && isSchemaCacheMissingTableError(existingRes.error, 'chats')) {
    await tryReloadChatsSchema(ctx);
    existingRes = await writer
      .from('chats')
      .select('id')
      .eq('student_id', studentId)
      .eq('advisor_id', advisorId)
      .eq('chat_kind', 'student_advisor')
      .eq('status', 'active')
      .maybeSingle();
    if (existingRes.error && isSchemaCacheMissingTableError(existingRes.error, 'chats')) {
      return makeDirectChatId(fallbackPartnerId);
    }
  }

  if (existingRes.data?.id) return existingRes.data.id;

  const { data: anyActive, error: anyActiveErr } = await writer
    .from('chats')
    .select('id, advisor_id')
    .eq('student_id', studentId)
    .eq('chat_kind', 'student_advisor')
    .eq('status', 'active')
    .maybeSingle();

  if (anyActiveErr && isSchemaCacheMissingTableError(anyActiveErr, 'chats')) {
    return makeDirectChatId(fallbackPartnerId);
  }

  if (anyActive?.id) {
    if (anyActive.advisor_id === advisorId) return anyActive.id;
    await writer
      .from('chats')
      .update({
        status: 'archived',
        archived_at: new Date().toISOString(),
        archived_reason: 'Level advisor changed',
      })
      .eq('id', anyActive.id);
  }

  const { data: created, error: createErr } = await writer
    .from('chats')
    .insert({
      student_id: studentId,
      advisor_id: advisorId,
      chat_kind: 'student_advisor',
      status: 'active',
    })
    .select('id')
    .maybeSingle();

  if (createErr && isSchemaCacheMissingTableError(createErr, 'chats')) {
    return makeDirectChatId(fallbackPartnerId);
  }

  return created?.id ?? null;
}

export async function ensureAuthorizedDirectChat(
  ctx: AuthenticatedPortalContext,
  targetUserId: string
): Promise<
  | { ok: true; chatId: string; partnerId: string }
  | { ok: false; status: number; error: string }
> {
  const cleanTarget = targetUserId.trim();
  if (!cleanTarget) {
    return { ok: false, status: 400, error: 'Target recipient ID is required.' };
  }
  if (cleanTarget === ctx.userId) {
    return { ok: false, status: 400, error: 'You cannot send a message to yourself.' };
  }

  const writer = ctx.service ?? ctx.supabase;
  const { data: targetProfile } = await ctx.reader
    .from('profiles')
    .select('id, role, department_id, faculty_id')
    .eq('id', cleanTarget)
    .maybeSingle();

  if (!targetProfile) {
    return { ok: false, status: 404, error: 'Target user profile was not found.' };
  }

  const [actorResolvedAdvisorId, lecturerScopedIds, targetStudentMeta] = await Promise.all([
    ctx.profile.role === 'student'
      ? resolveAdvisorIdForStudent(ctx, ctx.userId)
      : Promise.resolve(null),
    ctx.profile.role === 'lecturer'
      ? getScopedStudentIds(ctx).then((ids) => new Set(ids))
      : Promise.resolve(new Set<string>()),
    targetProfile.role === 'student'
      ? ctx.reader
          .from('student_profiles')
          .select('assigned_advisor_id')
          .eq('user_id', targetProfile.id)
          .maybeSingle()
          .then((res) => res.data?.assigned_advisor_id ?? null)
      : Promise.resolve(null),
  ]);

  const permission = resolveDirectChatPermission(
    {
      userId: ctx.userId,
      role: ctx.profile.role,
      departmentId: ctx.departmentId,
      facultyId: ctx.facultyId,
    },
    {
      userId: targetProfile.id,
      role: targetProfile.role,
      departmentId: targetProfile.department_id,
      facultyId: targetProfile.faculty_id,
      assignedAdvisorId: targetStudentMeta,
    },
    {
      actorResolvedAdvisorId,
      lecturerScopedStudentIds: lecturerScopedIds,
    }
  );

  if (!permission.allowed) {
    return { ok: false, status: 403, error: permission.reason };
  }

  if (permission.chatKind === 'student_advisor') {
    const chatId = await ensureActiveStudentAdvisorChat(
      ctx,
      permission.studentId,
      permission.advisorId
    );
    if (!chatId) {
      return { ok: false, status: 500, error: 'Unable to open direct advisor conversation.' };
    }
    return { ok: true, chatId, partnerId: targetProfile.id };
  }

  let existingStaffRes = await writer
    .from('chats')
    .select('id')
    .or(
      `and(student_id.eq.${ctx.userId},advisor_id.eq.${targetProfile.id}),and(student_id.eq.${targetProfile.id},advisor_id.eq.${ctx.userId})`
    )
    .eq('status', 'active')
    .limit(1)
    .maybeSingle();

  if (
    existingStaffRes.error &&
    isSchemaCacheMissingTableError(existingStaffRes.error, 'chats')
  ) {
    await tryReloadChatsSchema(ctx);
    existingStaffRes = await writer
      .from('chats')
      .select('id')
      .or(
        `and(student_id.eq.${ctx.userId},advisor_id.eq.${targetProfile.id}),and(student_id.eq.${targetProfile.id},advisor_id.eq.${ctx.userId})`
      )
      .eq('status', 'active')
      .limit(1)
      .maybeSingle();

    if (
      existingStaffRes.error &&
      isSchemaCacheMissingTableError(existingStaffRes.error, 'chats')
    ) {
      return {
        ok: true,
        chatId: makeDirectChatId(targetProfile.id),
        partnerId: targetProfile.id,
      };
    }
  }

  if (existingStaffRes.data?.id) {
    return { ok: true, chatId: existingStaffRes.data.id, partnerId: targetProfile.id };
  }

  const { data: createdStaffChat, error: createErr } = await writer
    .from('chats')
    .insert({
      student_id: permission.studentId,
      advisor_id: permission.advisorId,
      chat_kind: 'staff',
      status: 'active',
    })
    .select('id')
    .maybeSingle();

  if (createErr && isSchemaCacheMissingTableError(createErr, 'chats')) {
    return {
      ok: true,
      chatId: makeDirectChatId(targetProfile.id),
      partnerId: targetProfile.id,
    };
  }

  if (createErr || !createdStaffChat?.id) {
    return {
      ok: false,
      status: 500,
      error: createErr?.message || 'Unable to create direct conversation.',
    };
  }

  return { ok: true, chatId: createdStaffChat.id, partnerId: targetProfile.id };
}

async function getFallbackMessageThreads(
  ctx: AuthenticatedPortalContext,
  ensureChatWithUserId?: string | null
): Promise<{
  activeChats: ChatThread[];
  archivedChats: ChatThread[];
  ensuredChatId: string | null;
}> {
  const authorizedPartnerIds = new Set<string>();
  let ensuredChatId: string | null = null;

  if (ctx.profile.role === 'student') {
    const advisorId = await resolveAdvisorIdForStudent(ctx, ctx.userId);
    if (advisorId) {
      authorizedPartnerIds.add(advisorId);
      if (ensureChatWithUserId === advisorId) {
        ensuredChatId = makeDirectChatId(advisorId);
      }
    }
  } else if (ctx.profile.role === 'lecturer') {
    const [studentIds, hodRes] = await Promise.all([
      getScopedStudentIds(ctx),
      ctx.departmentId
        ? ctx.reader
            .from('profiles')
            .select('id')
            .eq('role', 'hod')
            .eq('department_id', ctx.departmentId)
        : Promise.resolve({ data: [] }),
    ]);
    for (const sid of studentIds) authorizedPartnerIds.add(sid);
    for (const h of hodRes.data ?? []) {
      if (h.id !== ctx.userId) authorizedPartnerIds.add(h.id);
    }
  } else if (ctx.profile.role === 'hod') {
    const [{ data: deptStaff }, { data: deptStudents }, { data: deans }] =
      await Promise.all([
        ctx.departmentId
          ? ctx.reader
              .from('profiles')
              .select('id')
              .eq('department_id', ctx.departmentId)
              .eq('role', 'lecturer')
          : Promise.resolve({ data: [] }),
        ctx.departmentId
          ? ctx.reader
              .from('profiles')
              .select('id')
              .eq('department_id', ctx.departmentId)
              .eq('role', 'student')
          : Promise.resolve({ data: [] }),
        ctx.facultyId
          ? ctx.reader
              .from('profiles')
              .select('id')
              .eq('faculty_id', ctx.facultyId)
              .eq('role', 'dean')
          : Promise.resolve({ data: [] }),
      ]);
    for (const peer of [...(deptStaff ?? []), ...(deans ?? []), ...(deptStudents ?? [])]) {
      if (peer.id !== ctx.userId) authorizedPartnerIds.add(peer.id);
    }
  } else if (ctx.profile.role === 'dean' && ctx.facultyId) {
    const [{ data: hods }, { data: lecturers }, { data: facStudents }] =
      await Promise.all([
        ctx.reader
          .from('profiles')
          .select('id')
          .eq('faculty_id', ctx.facultyId)
          .eq('role', 'hod'),
        ctx.reader
          .from('profiles')
          .select('id')
          .eq('faculty_id', ctx.facultyId)
          .eq('role', 'lecturer'),
        ctx.reader
          .from('profiles')
          .select('id')
          .eq('faculty_id', ctx.facultyId)
          .eq('role', 'student')
          .limit(80),
      ]);
    for (const peer of [...(hods ?? []), ...(lecturers ?? []), ...(facStudents ?? [])]) {
      if (peer.id !== ctx.userId) authorizedPartnerIds.add(peer.id);
    }
  } else if (ctx.profile.role === 'admin') {
    const { data: staff } = await ctx.reader
      .from('profiles')
      .select('id')
      .neq('id', ctx.userId)
      .in('role', ['dean', 'hod', 'lecturer'])
      .limit(25);
    for (const s of staff ?? []) {
      authorizedPartnerIds.add(s.id);
    }
  }

  if (ensureChatWithUserId && ensureChatWithUserId !== ctx.userId && !ensuredChatId) {
    if (authorizedPartnerIds.has(ensureChatWithUserId)) {
      ensuredChatId = makeDirectChatId(ensureChatWithUserId);
    } else {
      const check = await ensureAuthorizedDirectChat(ctx, ensureChatWithUserId);
      if (check.ok) {
        authorizedPartnerIds.add(check.partnerId);
        ensuredChatId = check.chatId;
      }
    }
  }

  const { data: directMessages } = await ctx.reader
    .from('messages')
    .select('id, sender_id, recipient_id, body, created_at, read_at')
    .or(`sender_id.eq.${ctx.userId},recipient_id.eq.${ctx.userId}`)
    .order('created_at', { ascending: true });

  for (const m of directMessages ?? []) {
    const partnerId = m.sender_id === ctx.userId ? m.recipient_id : m.sender_id;
    if (
      ctx.profile.role !== 'student' &&
      partnerId &&
      partnerId !== ctx.userId
    ) {
      authorizedPartnerIds.add(partnerId);
    }
  }

  authorizedPartnerIds.delete(ctx.userId);
  const partnerIds = Array.from(authorizedPartnerIds);
  if (partnerIds.length === 0) {
    return { activeChats: [], archivedChats: [], ensuredChatId: null };
  }

  const [partnersRes, partnerStudentsRes, deptsRes, facsRes] = await Promise.all([
    ctx.reader
      .from('profiles')
      .select('id, full_name, role, staff_id, department_id, faculty_id')
      .in('id', partnerIds),
    ctx.reader
      .from('student_profiles')
      .select('user_id, matric_no, level, admission_session')
      .in('user_id', partnerIds),
    ctx.reader.from('departments').select('id, name'),
    ctx.reader.from('faculties').select('id, name'),
  ]);

  const deptNameMap = new Map((deptsRes.data ?? []).map((d) => [d.id, d.name]));
  const facNameMap = new Map((facsRes.data ?? []).map((f) => [f.id, f.name]));
  const studentMetaMap = new Map(
    (partnerStudentsRes.data ?? []).map((s) => [s.user_id, s])
  );
  const partnerMap = new Map((partnersRes.data ?? []).map((p) => [p.id, p]));

  const messagesByPartner = new Map<string, ChatMessage[]>();
  const unreadByPartner = new Map<string, number>();

  for (const m of directMessages ?? []) {
    const partnerId = m.sender_id === ctx.userId ? m.recipient_id : m.sender_id;
    if (!partnerId || partnerId === ctx.userId || !authorizedPartnerIds.has(partnerId)) {
      continue;
    }
    const syntheticChatId = makeDirectChatId(partnerId);
    const isMine = m.sender_id === ctx.userId;
    const senderProfile = isMine ? null : partnerMap.get(m.sender_id);
    const list = messagesByPartner.get(partnerId) ?? [];
    list.push({
      id: m.id,
      chat_id: syntheticChatId,
      body: m.body,
      created_at: m.created_at,
      read_at: m.read_at,
      is_mine: isMine,
      sender_name: isMine
        ? ctx.profile.full_name
        : senderProfile?.full_name || 'Advisor',
    });
    messagesByPartner.set(partnerId, list);

    if (!isMine && m.recipient_id === ctx.userId && !m.read_at) {
      unreadByPartner.set(partnerId, (unreadByPartner.get(partnerId) ?? 0) + 1);
    }
  }

  const fallbackUpdatedAt = new Date().toISOString();
  const threads: ChatThread[] = partnerIds
    .map((partnerId): ChatThread | null => {
      const p = partnerMap.get(partnerId);
      if (!p) return null;
      const sp = studentMetaMap.get(partnerId);
      const msgs = messagesByPartner.get(partnerId) ?? [];
      const last = msgs.length > 0 ? msgs[msgs.length - 1] : null;
      const syntheticChatId = makeDirectChatId(partnerId);

      return {
        id: syntheticChatId,
        status: 'active',
        archived_at: null,
        archived_reason: null,
        updated_at: last?.created_at || fallbackUpdatedAt,
        unread_count: unreadByPartner.get(partnerId) ?? 0,
        partner: {
          user_id: partnerId,
          name: p.full_name,
          role: p.role,
          role_label: roleDisplayLabel(p.role),
          identifier:
            ctx.profile.role === 'student'
              ? null
              : p.role === 'student'
                ? sp?.matric_no ?? null
                : p.staff_id,
          department: p.department_id ? deptNameMap.get(p.department_id) ?? null : null,
          faculty: p.faculty_id ? facNameMap.get(p.faculty_id) ?? null : null,
          level: sp?.level ? `${sp.level} Level` : null,
          admission_session: sp?.admission_session ?? null,
          email: null,
        },
        last_message: last
          ? {
              body: last.body,
              created_at: last.created_at,
              is_mine: last.is_mine,
            }
          : null,
        messages: msgs,
      };
    })
    .filter((t): t is ChatThread => t !== null)
    .sort((a, b) => {
      const aHasMsg = a.last_message ? 1 : 0;
      const bHasMsg = b.last_message ? 1 : 0;
      if (aHasMsg !== bHasMsg) return bHasMsg - aHasMsg;
      if (aHasMsg && bHasMsg) {
        return (
          new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
        );
      }
      return a.partner.name.localeCompare(b.partner.name);
    });

  return {
    activeChats: threads,
    archivedChats: [],
    ensuredChatId,
  };
}

export async function getMessagesThreads(
  ctx: AuthenticatedPortalContext,
  ensureChatWithUserId?: string | null
): Promise<{
  activeChats: ChatThread[];
  archivedChats: ChatThread[];
  ensuredChatId: string | null;
}> {
  const writer = ctx.service ?? ctx.supabase;

  let chatsQuery = await ctx.reader
    .from('chats')
    .select('id, student_id, advisor_id, chat_kind, status, archived_at, archived_reason, updated_at')
    .or(`student_id.eq.${ctx.userId},advisor_id.eq.${ctx.userId}`)
    .order('updated_at', { ascending: false });

  if (chatsQuery.error && isSchemaCacheMissingTableError(chatsQuery.error, 'chats')) {
    await tryReloadChatsSchema(ctx);
    chatsQuery = await ctx.reader
      .from('chats')
      .select('id, student_id, advisor_id, chat_kind, status, archived_at, archived_reason, updated_at')
      .or(`student_id.eq.${ctx.userId},advisor_id.eq.${ctx.userId}`)
      .order('updated_at', { ascending: false });

    if (chatsQuery.error && isSchemaCacheMissingTableError(chatsQuery.error, 'chats')) {
      return getFallbackMessageThreads(ctx, ensureChatWithUserId);
    }
  }

  let chatRows = (chatsQuery.data ?? []).filter(
    (c) => c.student_id !== c.advisor_id
  );
  let createdAny = false;
  let ensuredChatId: string | null = null;
  let studentResolvedAdvisorId: string | null = null;

  if (ctx.profile.role === 'student') {
    studentResolvedAdvisorId = await resolveAdvisorIdForStudent(ctx, ctx.userId);
    const staleChats = chatRows.filter(
      (c) =>
        c.status === 'active' &&
        c.chat_kind === 'student_advisor' &&
        c.advisor_id !== studentResolvedAdvisorId
    );
    if (staleChats.length > 0) {
      await writer
        .from('chats')
        .update({
          status: 'archived',
          archived_at: new Date().toISOString(),
          archived_reason: studentResolvedAdvisorId
            ? 'Level advisor updated'
            : 'Level advisor unassigned',
        })
        .in(
          'id',
          staleChats.map((c) => c.id)
        );
      createdAny = true;
    }

    if (studentResolvedAdvisorId) {
      const existingMatch = chatRows.find(
        (c) =>
          c.status === 'active' &&
          c.chat_kind === 'student_advisor' &&
          c.advisor_id === studentResolvedAdvisorId
      );
      if (existingMatch) {
        if (ensureChatWithUserId === studentResolvedAdvisorId) {
          ensuredChatId = existingMatch.id;
        }
      } else {
        const ensured = await ensureActiveStudentAdvisorChat(
          ctx,
          ctx.userId,
          studentResolvedAdvisorId
        );
        if (ensured) {
          createdAny = true;
          if (ensureChatWithUserId === studentResolvedAdvisorId) {
            ensuredChatId = ensured;
          }
        }
      }
    }
  } else {
    const activePartnerMap = new Map<string, string>();
    for (const c of chatRows) {
      if (c.status === 'active') {
        const pid = c.student_id === ctx.userId ? c.advisor_id : c.student_id;
        activePartnerMap.set(pid, c.id);
      }
    }

    const inserts: Array<{
      student_id: string;
      advisor_id: string;
      chat_kind: 'student_advisor' | 'staff';
      status: 'active';
    }> = [];

    if (ctx.profile.role === 'lecturer') {
      const [studentIds, hodRes] = await Promise.all([
        getScopedStudentIds(ctx),
        ctx.departmentId
          ? ctx.reader
              .from('profiles')
              .select('id')
              .eq('role', 'hod')
              .eq('department_id', ctx.departmentId)
          : Promise.resolve({ data: [] }),
      ]);

      const missingStudents = studentIds.filter((sid) => !activePartnerMap.has(sid));
      if (missingStudents.length > 0) {
        await writer
          .from('chats')
          .update({
            status: 'archived',
            archived_at: new Date().toISOString(),
            archived_reason: 'Level advisor changed',
          })
          .in('student_id', missingStudents)
          .eq('chat_kind', 'student_advisor')
          .eq('status', 'active')
          .neq('advisor_id', ctx.userId);

        for (const sid of missingStudents) {
          inserts.push({
            student_id: sid,
            advisor_id: ctx.userId,
            chat_kind: 'student_advisor',
            status: 'active',
          });
        }
      }

      for (const h of hodRes.data ?? []) {
        if (h.id !== ctx.userId && !activePartnerMap.has(h.id)) {
          inserts.push({
            student_id: ctx.userId,
            advisor_id: h.id,
            chat_kind: 'staff',
            status: 'active',
          });
        }
      }
    } else if (ctx.profile.role === 'hod') {
      const [{ data: deptStaff }, { data: deptStudents }, { data: deans }] =
        await Promise.all([
          ctx.departmentId
            ? ctx.reader
                .from('profiles')
                .select('id')
                .eq('department_id', ctx.departmentId)
                .eq('role', 'lecturer')
            : Promise.resolve({ data: [] }),
          ctx.departmentId
            ? ctx.reader
                .from('profiles')
                .select('id')
                .eq('department_id', ctx.departmentId)
                .eq('role', 'student')
            : Promise.resolve({ data: [] }),
          ctx.facultyId
            ? ctx.reader
                .from('profiles')
                .select('id')
                .eq('faculty_id', ctx.facultyId)
                .eq('role', 'dean')
            : Promise.resolve({ data: [] }),
        ]);
      for (const peer of [
        ...(deptStaff ?? []),
        ...(deans ?? []),
        ...(deptStudents ?? []),
      ]) {
        if (peer.id !== ctx.userId && !activePartnerMap.has(peer.id)) {
          inserts.push({
            student_id: ctx.userId,
            advisor_id: peer.id,
            chat_kind: 'staff',
            status: 'active',
          });
        }
      }
    } else if (ctx.profile.role === 'dean' && ctx.facultyId) {
      const [{ data: hods }, { data: lecturers }, { data: facStudents }] =
        await Promise.all([
          ctx.reader
            .from('profiles')
            .select('id')
            .eq('faculty_id', ctx.facultyId)
            .eq('role', 'hod'),
          ctx.reader
            .from('profiles')
            .select('id')
            .eq('faculty_id', ctx.facultyId)
            .eq('role', 'lecturer'),
          ctx.reader
            .from('profiles')
            .select('id')
            .eq('faculty_id', ctx.facultyId)
            .eq('role', 'student')
            .limit(80),
        ]);
      for (const peer of [...(hods ?? []), ...(lecturers ?? []), ...(facStudents ?? [])]) {
        if (peer.id !== ctx.userId && !activePartnerMap.has(peer.id)) {
          inserts.push({
            student_id: ctx.userId,
            advisor_id: peer.id,
            chat_kind: 'staff',
            status: 'active',
          });
        }
      }
    } else if (ctx.profile.role === 'admin') {
      const { data: staff } = await ctx.reader
        .from('profiles')
        .select('id')
        .neq('id', ctx.userId)
        .in('role', ['dean', 'hod', 'lecturer'])
        .limit(25);
      for (const s of staff ?? []) {
        if (!activePartnerMap.has(s.id)) {
          inserts.push({
            student_id: ctx.userId,
            advisor_id: s.id,
            chat_kind: 'staff',
            status: 'active',
          });
        }
      }
    }

    if (inserts.length > 0) {
      const { error: batchInsertErr } = await writer.from('chats').insert(inserts);
      if (batchInsertErr && isSchemaCacheMissingTableError(batchInsertErr, 'chats')) {
        return getFallbackMessageThreads(ctx, ensureChatWithUserId);
      }
      createdAny = true;
    }

    if (ensureChatWithUserId && ensureChatWithUserId !== ctx.userId) {
      const existingActiveId = activePartnerMap.get(ensureChatWithUserId);
      if (existingActiveId) {
        ensuredChatId = existingActiveId;
      } else {
        const ensured = await ensureAuthorizedDirectChat(ctx, ensureChatWithUserId);
        if (ensured.ok) {
          ensuredChatId = ensured.chatId;
          createdAny = true;
        }
      }
    }
  }

  if (createdAny) {
    const { data: reloadedChats, error: reloadErr } = await ctx.reader
      .from('chats')
      .select('id, student_id, advisor_id, chat_kind, status, archived_at, archived_reason, updated_at')
      .or(`student_id.eq.${ctx.userId},advisor_id.eq.${ctx.userId}`)
      .order('updated_at', { ascending: false });
    if (reloadErr && isSchemaCacheMissingTableError(reloadErr, 'chats')) {
      return getFallbackMessageThreads(ctx, ensureChatWithUserId);
    }
    chatRows = (reloadedChats ?? chatRows).filter(
      (c) => c.student_id !== c.advisor_id
    );
  }

  // Strictly restrict students to ONLY their currently assigned direct Level Advisor thread
  // so non-advisors / former advisors cannot have their profiles viewed or be messaged.
  if (ctx.profile.role === 'student') {
    if (!studentResolvedAdvisorId) {
      return { activeChats: [], archivedChats: [], ensuredChatId: null };
    }
    chatRows = chatRows.filter(
      (c) =>
        c.status === 'active' &&
        c.chat_kind === 'student_advisor' &&
        c.student_id === ctx.userId &&
        c.advisor_id === studentResolvedAdvisorId
    );
    if (ensureChatWithUserId && ensureChatWithUserId !== studentResolvedAdvisorId) {
      ensuredChatId = null;
    }
  }

  if (ensureChatWithUserId && ensureChatWithUserId !== ctx.userId && !ensuredChatId) {
    const found = chatRows.find(
      (c) =>
        (c.student_id === ensureChatWithUserId ||
          c.advisor_id === ensureChatWithUserId) &&
        c.status === 'active'
    );
    ensuredChatId = found?.id ?? null;
  }

  if (chatRows.length === 0) {
    return { activeChats: [], archivedChats: [], ensuredChatId: null };
  }

  const partnerIds = Array.from(
    new Set(
      chatRows
        .map((c) => (c.student_id === ctx.userId ? c.advisor_id : c.student_id))
        .filter((pid) => pid !== ctx.userId)
    )
  );

  const [partnersRes, partnerStudentsRes, deptsRes, facsRes, messagesRes] =
    await Promise.all([
      partnerIds.length > 0
        ? ctx.reader
            .from('profiles')
            .select('id, full_name, role, staff_id, department_id, faculty_id')
            .in('id', partnerIds)
        : Promise.resolve({ data: [] }),
      partnerIds.length > 0
        ? ctx.reader
            .from('student_profiles')
            .select('user_id, matric_no, level, admission_session')
            .in('user_id', partnerIds)
        : Promise.resolve({ data: [] }),
      ctx.reader.from('departments').select('id, name'),
      ctx.reader.from('faculties').select('id, name'),
      ctx.reader
        .from('messages')
        .select('id, chat_id, sender_id, recipient_id, body, created_at, read_at')
        .in(
          'chat_id',
          chatRows.map((c) => c.id)
        )
        .order('created_at', { ascending: true }),
    ]);

  const deptNameMap = new Map((deptsRes.data ?? []).map((d) => [d.id, d.name]));
  const facNameMap = new Map((facsRes.data ?? []).map((f) => [f.id, f.name]));
  const studentMetaMap = new Map(
    (partnerStudentsRes.data ?? []).map((s) => [s.user_id, s])
  );
  const partnerMap = new Map((partnersRes.data ?? []).map((p) => [p.id, p]));

  const messagesByChat = new Map<string, ChatMessage[]>();
  const unreadByChat = new Map<string, number>();

  for (const m of messagesRes.data ?? []) {
    if (!m.chat_id) continue;
    const isMine = m.sender_id === ctx.userId;
    const senderProfile = isMine ? null : partnerMap.get(m.sender_id);
    const list = messagesByChat.get(m.chat_id) ?? [];
    list.push({
      id: m.id,
      chat_id: m.chat_id,
      body: m.body,
      created_at: m.created_at,
      read_at: m.read_at,
      is_mine: isMine,
      sender_name: isMine
        ? ctx.profile.full_name
        : senderProfile?.full_name || 'Advisor',
    });
    messagesByChat.set(m.chat_id, list);

    if (!isMine && m.recipient_id === ctx.userId && !m.read_at) {
      unreadByChat.set(m.chat_id, (unreadByChat.get(m.chat_id) ?? 0) + 1);
    }
  }

  const threads: ChatThread[] = chatRows
    .map((c): ChatThread | null => {
      const partnerId = c.student_id === ctx.userId ? c.advisor_id : c.student_id;
      if (partnerId === ctx.userId) return null;
      const p = partnerMap.get(partnerId);
      if (!p) return null;
      const sp = studentMetaMap.get(partnerId);
      const msgs = messagesByChat.get(c.id) ?? [];
      const last = msgs.length > 0 ? msgs[msgs.length - 1] : null;

      return {
        id: c.id,
        status: c.status,
        archived_at: c.archived_at,
        archived_reason: c.archived_reason,
        updated_at: last?.created_at || c.updated_at,
        unread_count: unreadByChat.get(c.id) ?? 0,
        partner: {
          user_id: partnerId,
          name: p.full_name,
          role: p.role,
          role_label: roleDisplayLabel(p.role),
          identifier:
            ctx.profile.role === 'student'
              ? null
              : p.role === 'student'
                ? sp?.matric_no ?? null
                : p.staff_id,
          department: p.department_id ? deptNameMap.get(p.department_id) ?? null : null,
          faculty: p.faculty_id ? facNameMap.get(p.faculty_id) ?? null : null,
          level: sp?.level ? `${sp.level} Level` : null,
          admission_session: sp?.admission_session ?? null,
          email: null,
        },
        last_message: last
          ? {
              body: last.body,
              created_at: last.created_at,
              is_mine: last.is_mine,
            }
          : null,
        messages: msgs,
      };
    })
    .filter((t): t is ChatThread => t !== null);

  return {
    activeChats: threads.filter((t) => t.status === 'active'),
    archivedChats:
      ctx.profile.role === 'student'
        ? []
        : threads.filter((t) => t.status === 'archived'),
    ensuredChatId,
  };
}
