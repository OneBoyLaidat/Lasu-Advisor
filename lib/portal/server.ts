import { createClient as createAdminClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import {
  calculateGradeFromScore,
  computeStudentAcademicOverview,
  deriveFallbackAccessCode,
  getCurrentAcademicSession,
  getDegreeClassification,
} from '@/lib/academic';
import { normalizeMatric } from '@/lib/identity';
import type { Database } from '@/lib/database.types';
import type {
  AdvisingMeeting,
  AdvisingStudentOption,
  AdvisorSummary,
  AtRiskStudentAlert,
  ChatMessage,
  ChatThread,
  CohortAssignmentSummary,
  CohortStudentResultSummary,
  KpiCard,
  NotificationItem,
  Profile,
  ResultCourseRow,
  Role,
  StudentAcademicOverview,
} from '@/lib/types';

export function getServiceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  return createAdminClient<Database>(url, serviceKey, {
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
  access_code?: string | null;
};

async function resolveAssignedAdvisorForStudent(
  reader: AuthenticatedPortalContext['reader'],
  studentUserId: string,
  departmentId: string | null,
  programme: string,
  admissionSession: string,
  level: number,
  explicitAdvisorId: string | null | undefined
): Promise<{ advisorId: string | null; summary: AdvisorSummary | null }> {
  let advisorId = explicitAdvisorId ?? null;

  if (!advisorId && departmentId) {
    const { data: cohortAssignment } = await reader
      .from('adviser_assignments')
      .select('lecturer_id')
      .eq('department_id', departmentId)
      .eq('programme', programme)
      .eq('admission_session', admissionSession)
      .eq('level', level)
      .is('ends_at', null)
      .maybeSingle();
    advisorId = cohortAssignment?.lecturer_id ?? null;

    if (!advisorId) {
      // Fall back to any active advisor in the same department & level
      const { data: deptLevelAssignment } = await reader
        .from('adviser_assignments')
        .select('lecturer_id')
        .eq('department_id', departmentId)
        .eq('level', level)
        .is('ends_at', null)
        .limit(1)
        .maybeSingle();
      advisorId = deptLevelAssignment?.lecturer_id ?? null;
    }
  }

  if (!advisorId) {
    return { advisorId: null, summary: null };
  }

  const { data: adv } = await reader
    .from('profiles')
    .select('id, full_name, role, email, staff_id, department_id, faculty_id')
    .eq('id', advisorId)
    .maybeSingle();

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
      staff_id: adv.staff_id,
      department: deptRes.data?.name ?? null,
      faculty: facRes.data?.name ?? null,
      role_label: roleDisplayLabel(adv.role),
      email: adv.email,
    },
  };
}

export async function getAuthenticatedPortalContext(): Promise<
  | { authenticated: false }
  | { authenticated: true; incomplete: true; profileErrorMessage?: string }
  | ({ authenticated: true; incomplete: false } & AuthenticatedPortalContext)
> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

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
      user.id,
      rawProfile.department_id,
      studentRes.data.programme,
      studentRes.data.admission_session,
      studentRes.data.level,
      studentRes.data.assigned_advisor_id
    );
    assignedAdvisor = resolved.summary;
  }

  let assignedCohorts: CohortAssignmentSummary[] = [];
  let assignedStudentsCount = 0;

  if (rawProfile.role === 'lecturer') {
    const [{ data: assignments }, { data: explicitStudents }] = await Promise.all([
      reader
        .from('adviser_assignments')
        .select('programme, admission_session, level, department_id')
        .eq('lecturer_id', user.id)
        .is('ends_at', null),
      reader
        .from('student_profiles')
        .select('user_id, programme, admission_session, level')
        .eq('assigned_advisor_id', user.id)
        .then((res) => (res.error ? { data: [] } : res)),
    ]);

    const seenStudents = new Set<string>();
    for (const s of explicitStudents ?? []) {
      seenStudents.add(s.user_id);
    }

    for (const a of assignments ?? []) {
      const { data: cohortStudents } = await reader
        .from('student_profiles')
        .select('user_id, assigned_advisor_id')
        .eq('programme', a.programme)
        .eq('admission_session', a.admission_session)
        .eq('level', a.level);

      let cohortCount = 0;
      for (const st of cohortStudents ?? []) {
        if (!st.assigned_advisor_id || st.assigned_advisor_id === user.id) {
          seenStudents.add(st.user_id);
          cohortCount += 1;
        }
      }
      assignedCohorts.push({
        programme: a.programme,
        admission_session: a.admission_session,
        level: a.level,
        student_count: cohortCount,
      });
    }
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
    access_code: rawProfile.access_code || deriveFallbackAccessCode(user.id),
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

  if (ctx.profile.role === 'lecturer') {
    const ids = new Set<string>();
    const [{ data: explicit }, { data: assignments }] = await Promise.all([
      ctx.reader
        .from('student_profiles')
        .select('user_id')
        .eq('assigned_advisor_id', ctx.userId)
        .then((res) => (res.error ? { data: [] } : res)),
      ctx.reader
        .from('adviser_assignments')
        .select('programme, admission_session, level')
        .eq('lecturer_id', ctx.userId)
        .is('ends_at', null),
    ]);

    for (const s of explicit ?? []) ids.add(s.user_id);

    for (const a of assignments ?? []) {
      const { data: cohort } = await ctx.reader
        .from('student_profiles')
        .select('user_id, assigned_advisor_id')
        .eq('programme', a.programme)
        .eq('admission_session', a.admission_session)
        .eq('level', a.level);
      for (const st of cohort ?? []) {
        if (!st.assigned_advisor_id || st.assigned_advisor_id === ctx.userId) {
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

  if (ctx.profile.role === 'admin') {
    const { data } = await ctx.reader
      .from('profiles')
      .select('id')
      .eq('role', 'student');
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

export async function getDashboardKpis(
  ctx: AuthenticatedPortalContext
): Promise<KpiCard[]> {
  if (ctx.profile.role === 'student') {
    const map = await fetchCoursesForStudents(ctx.reader, [ctx.userId]);
    const overview =
      map.get(ctx.userId)?.overview ??
      computeStudentAcademicOverview([], ctx.profile.required_credits, []);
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

  if (ctx.profile.role === 'lecturer') {
    const studentIds = await getScopedStudentIds(ctx);
    const map = await fetchCoursesForStudents(ctx.reader, studentIds);
    let withCarryovers = 0;
    let atRiskCount = 0;
    let cgpaSum = 0;
    let cgpaCount = 0;

    for (const entry of map.values()) {
      if (entry.overview.carryover_count > 0) withCarryovers += 1;
      if (entry.overview.is_at_risk) atRiskCount += 1;
      if (entry.overview.cgpa !== null) {
        cgpaSum += entry.overview.cgpa;
        cgpaCount += 1;
      }
    }

    const avgCgpa = cgpaCount > 0 ? (cgpaSum / cgpaCount).toFixed(2) : '—';
    const avgClass =
      cgpaCount > 0 ? getDegreeClassification(cgpaSum / cgpaCount).label : null;
    return [
      {
        label: 'Assigned Students',
        value: studentIds.length,
        note:
          ctx.profile.assigned_cohorts && ctx.profile.assigned_cohorts.length > 0
            ? `${ctx.profile.assigned_cohorts.length} active cohort(s)`
            : 'Active advising cohort',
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

  if (ctx.profile.role === 'hod') {
    const studentIds = await getScopedStudentIds(ctx);
    const [map, advisorsRes] = await Promise.all([
      fetchCoursesForStudents(ctx.reader, studentIds),
      ctx.departmentId
        ? ctx.reader
            .from('adviser_assignments')
            .select('lecturer_id')
            .eq('department_id', ctx.departmentId)
            .is('ends_at', null)
        : Promise.resolve({ data: [] }),
    ]);

    let atRiskCount = 0;
    let cgpaSum = 0;
    let cgpaCount = 0;
    for (const entry of map.values()) {
      if (entry.overview.is_at_risk) atRiskCount += 1;
      if (entry.overview.cgpa !== null) {
        cgpaSum += entry.overview.cgpa;
        cgpaCount += 1;
      }
    }
    const activeAdvisors = new Set((advisorsRes.data ?? []).map((a) => a.lecturer_id)).size;

    return [
      {
        label: 'Department Students',
        value: studentIds.length,
        note: `${activeAdvisors} active level advisor(s)`,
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
        value: cgpaCount > 0 ? (cgpaSum / cgpaCount).toFixed(2) : '—',
        badge: cgpaCount > 0 ? getDegreeClassification(cgpaSum / cgpaCount).label : null,
        note: cgpaCount > 0 ? `Across ${cgpaCount} graded student(s)` : 'Awaiting graded results',
        icon: 'graduation',
        tone: 'default',
      },
    ];
  }

  if (ctx.profile.role === 'dean') {
    const studentIds = await getScopedStudentIds(ctx);
    const map = await fetchCoursesForStudents(ctx.reader, studentIds);

    let atRiskCount = 0;
    let cgpaSum = 0;
    let cgpaCount = 0;
    for (const entry of map.values()) {
      if (entry.overview.is_at_risk) atRiskCount += 1;
      if (entry.overview.cgpa !== null) {
        cgpaSum += entry.overview.cgpa;
        cgpaCount += 1;
      }
    }

    return [
      {
        label: 'Faculty Students',
        value: studentIds.length,
        note: ctx.profile.faculty || 'Faculty-wide enrollment',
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
        value: cgpaCount > 0 ? (cgpaSum / cgpaCount).toFixed(2) : '—',
        badge: cgpaCount > 0 ? getDegreeClassification(cgpaSum / cgpaCount).label : null,
        note: cgpaCount > 0 ? `Across ${cgpaCount} graded student(s)` : 'Awaiting graded results',
        icon: 'award',
        tone: 'default',
      },
    ];
  }

  // Admin KPIs
  const [usersRes, resetsRes, submissionsRes] = await Promise.all([
    ctx.reader.from('profiles').select('id', { count: 'exact', head: true }),
    ctx.reader
      .from('password_reset_requests')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'pending')
      .then((res) => (res.error ? { count: 0 } : res)),
    ctx.reader.from('result_submissions').select('id', { count: 'exact', head: true }),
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
      label: 'Pending Password Resets',
      value: resetsRes.count ?? 0,
      note: 'Manage queue in Profile / Settings',
      icon: 'lock',
      tone: (resetsRes.count ?? 0) > 0 ? 'warning' : 'default',
    },
    {
      label: 'Verified Result Slips',
      value: submissionsRes.count ?? 0,
      note: 'OCR-verified submissions',
      icon: 'fileText',
      tone: 'default',
    },
  ];
}

export async function getResultsPageData(
  ctx: AuthenticatedPortalContext
): Promise<{
  studentOverview: StudentAcademicOverview | null;
  cohortResults: CohortStudentResultSummary[];
}> {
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
      .select('programme, admission_session, level, assigned_advisor_id')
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
    studentId,
    prof?.department_id ?? ctx.departmentId,
    sp.programme,
    sp.admission_session,
    sp.level,
    sp.assigned_advisor_id
  );
  return resolved.advisorId;
}

export async function getAdvisingMeetings(
  ctx: AuthenticatedPortalContext
): Promise<AdvisingMeeting[]> {
  const query =
    ctx.profile.role === 'student'
      ? ctx.reader
          .from('advising_meetings')
          .select('*')
          .eq('student_id', ctx.userId)
      : ctx.profile.role === 'lecturer'
        ? ctx.reader
            .from('advising_meetings')
            .select('*')
            .eq('advisor_id', ctx.userId)
        : ctx.reader
            .from('advising_meetings')
            .select('*')
            .limit(40);

  const { data: rows, error } = await query.order('scheduled_for', {
    ascending: true,
  });

  if (error || !rows || rows.length === 0) {
    return [];
  }

  let scopedRows = rows;
  if (ctx.profile.role === 'hod' || ctx.profile.role === 'dean') {
    const allowedIds = new Set(await getScopedStudentIds(ctx));
    scopedRows = rows.filter(
      (r) => allowedIds.has(r.student_id) || r.advisor_id === ctx.userId
    );
  }

  const userIds = Array.from(
    new Set(scopedRows.flatMap((r) => [r.student_id, r.advisor_id]))
  );
  const studentIds = Array.from(new Set(scopedRows.map((r) => r.student_id)));

  const [{ data: profiles }, { data: studentProfiles }] = await Promise.all([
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
  ]);

  const profileMap = new Map((profiles ?? []).map((p) => [p.id, p]));
  const matricMap = new Map(
    (studentProfiles ?? []).map((sp) => [sp.user_id, sp.matric_no])
  );

  return scopedRows.map((m) => ({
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
    created_at: m.created_at,
    updated_at: m.updated_at,
    student_name: profileMap.get(m.student_id)?.full_name ?? 'Student',
    student_matric: matricMap.get(m.student_id) ?? null,
    advisor_name: profileMap.get(m.advisor_id)?.full_name ?? 'Level Advisor',
    advisor_staff_id: profileMap.get(m.advisor_id)?.staff_id ?? null,
    is_requester: m.requested_by === ctx.userId,
  }));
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
}> {
  const [kpis, resultsData, meetings] = await Promise.all([
    getDashboardKpis(ctx),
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
  };
}

export async function ensureActiveStudentAdvisorChat(
  ctx: AuthenticatedPortalContext,
  studentId: string,
  advisorId: string
): Promise<string | null> {
  const writer = ctx.service ?? ctx.supabase;
  const { data: existing } = await writer
    .from('chats')
    .select('id')
    .eq('student_id', studentId)
    .eq('advisor_id', advisorId)
    .eq('status', 'active')
    .maybeSingle();

  if (existing?.id) return existing.id;

  const { data: anyActive } = await writer
    .from('chats')
    .select('id, advisor_id')
    .eq('student_id', studentId)
    .eq('chat_kind', 'student_advisor')
    .eq('status', 'active')
    .maybeSingle();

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

  const { data: created } = await writer
    .from('chats')
    .insert({
      student_id: studentId,
      advisor_id: advisorId,
      chat_kind: 'student_advisor',
      status: 'active',
    })
    .select('id')
    .maybeSingle();

  return created?.id ?? null;
}

async function ensureScopedStaffChat(
  ctx: AuthenticatedPortalContext,
  userA: string,
  userB: string
): Promise<void> {
  if (userA === userB) return;
  const writer = ctx.service ?? ctx.supabase;
  const { data: existing } = await writer
    .from('chats')
    .select('id')
    .or(
      `and(student_id.eq.${userA},advisor_id.eq.${userB}),and(student_id.eq.${userB},advisor_id.eq.${userA})`
    )
    .eq('status', 'active')
    .limit(1)
    .maybeSingle();

  if (existing?.id) return;

  await writer.from('chats').insert({
    student_id: userA,
    advisor_id: userB,
    chat_kind: 'staff',
    status: 'active',
  });
}

export async function getMessagesThreads(
  ctx: AuthenticatedPortalContext
): Promise<{
  activeChats: ChatThread[];
  archivedChats: ChatThread[];
}> {
  if (ctx.profile.role === 'student') {
    const { data: sp } = await ctx.reader
      .from('student_profiles')
      .select('programme, level, admission_session, assigned_advisor_id')
      .eq('user_id', ctx.userId)
      .maybeSingle();

    if (sp) {
      const resolved = await resolveAssignedAdvisorForStudent(
        ctx.reader,
        ctx.userId,
        ctx.departmentId,
        sp.programme,
        sp.admission_session,
        sp.level,
        sp.assigned_advisor_id
      );
      if (resolved.advisorId) {
        await ensureActiveStudentAdvisorChat(ctx, ctx.userId, resolved.advisorId);
      }
    }
  } else if (ctx.profile.role === 'lecturer') {
    const studentIds = await getScopedStudentIds(ctx);
    for (const sid of studentIds) {
      await ensureActiveStudentAdvisorChat(ctx, sid, ctx.userId);
    }
    if (ctx.departmentId) {
      const { data: hods } = await ctx.reader
        .from('profiles')
        .select('id')
        .eq('role', 'hod')
        .eq('department_id', ctx.departmentId);
      for (const h of hods ?? []) {
        await ensureScopedStaffChat(ctx, ctx.userId, h.id);
      }
    }
  } else if (ctx.profile.role === 'hod') {
    const [{ data: deptStaff }, { data: deans }] = await Promise.all([
      ctx.departmentId
        ? ctx.reader
            .from('profiles')
            .select('id')
            .eq('department_id', ctx.departmentId)
            .in('role', ['lecturer'])
        : Promise.resolve({ data: [] }),
      ctx.facultyId
        ? ctx.reader
            .from('profiles')
            .select('id')
            .eq('faculty_id', ctx.facultyId)
            .eq('role', 'dean')
        : Promise.resolve({ data: [] }),
    ]);
    for (const peer of [...(deptStaff ?? []), ...(deans ?? [])]) {
      await ensureScopedStaffChat(ctx, ctx.userId, peer.id);
    }
  } else if (ctx.profile.role === 'dean' && ctx.facultyId) {
    const { data: hods } = await ctx.reader
      .from('profiles')
      .select('id')
      .eq('faculty_id', ctx.facultyId)
      .eq('role', 'hod');
    for (const h of hods ?? []) {
      await ensureScopedStaffChat(ctx, ctx.userId, h.id);
    }
  } else if (ctx.profile.role === 'admin') {
    const { data: staff } = await ctx.reader
      .from('profiles')
      .select('id')
      .neq('id', ctx.userId)
      .in('role', ['dean', 'hod', 'lecturer'])
      .limit(25);
    for (const s of staff ?? []) {
      await ensureScopedStaffChat(ctx, ctx.userId, s.id);
    }
  }

  // Load chats involving current user
  const { data: chatRows, error: chatsErr } = await ctx.reader
    .from('chats')
    .select('id, student_id, advisor_id, status, archived_at, archived_reason, updated_at')
    .or(`student_id.eq.${ctx.userId},advisor_id.eq.${ctx.userId}`)
    .order('updated_at', { ascending: false });

  if (chatsErr || !chatRows) {
    return { activeChats: [], archivedChats: [] };
  }

  const partnerIds = Array.from(
    new Set(
      chatRows.map((c) => (c.student_id === ctx.userId ? c.advisor_id : c.student_id))
    )
  );

  const [partnersRes, partnerStudentsRes, deptsRes, facsRes, messagesRes] =
    await Promise.all([
      partnerIds.length > 0
        ? ctx.reader
            .from('profiles')
            .select('id, full_name, role, email, staff_id, department_id, faculty_id')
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
      chatRows.length > 0
        ? ctx.reader
            .from('messages')
            .select('id, chat_id, sender_id, recipient_id, body, created_at, read_at')
            .in(
              'chat_id',
              chatRows.map((c) => c.id)
            )
            .order('created_at', { ascending: true })
        : Promise.resolve({ data: [] }),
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
    .map((c) => {
      const partnerId = c.student_id === ctx.userId ? c.advisor_id : c.student_id;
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
          identifier: p.role === 'student' ? sp?.matric_no ?? null : p.staff_id,
          department: p.department_id ? deptNameMap.get(p.department_id) ?? null : null,
          faculty: p.faculty_id ? facNameMap.get(p.faculty_id) ?? null : null,
          level: sp?.level ? `${sp.level} Level` : null,
          admission_session: sp?.admission_session ?? null,
          email: p.email,
        },
        last_message: last
          ? {
              body: last.body,
              created_at: last.created_at,
              is_mine: last.is_mine,
            }
          : null,
        messages: msgs,
      } satisfies ChatThread;
    })
    .filter((t): t is ChatThread => t !== null);

  return {
    activeChats: threads.filter((t) => t.status === 'active'),
    archivedChats: threads.filter((t) => t.status === 'archived'),
  };
}
