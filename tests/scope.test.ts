import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isSchemaCacheMissingTableError,
  makeDirectChatId,
  parseDirectChatPartnerId,
  resolveDirectChatPermission,
  validateCohortAssignment,
  validateInitialLevelCohortSlot,
  validateSingleHolderRoleTransition,
  type RoleHolderSummary,
} from '../lib/scope';
import {
  DEMO_COHORT_PLAN,
  DEMO_STAFF,
  DEMO_STUDENTS,
  shouldSeedMissingRecord,
} from '../lib/portal/demo-seed';
import {
  getSupabaseConfig,
  hasSupabaseAuthCookie,
  withTimeout,
} from '../lib/supabase/config';

const FAC_1 = 'fac-computing';
const FAC_2 = 'fac-engineering';
const DEPT_CSC = 'dept-csc';
const DEPT_DAS = 'dept-das';
const DEPT_SWE = 'dept-swe';

test('validateCohortAssignment enforces same-department matching, 100L-400L bounds, lecturers-only role, and 1-level-per-lecturer', () => {
  // 1. Cross-department assignment blocked (CSC lecturer -> DAS cohort)
  const crossDept = validateCohortAssignment({
    actorRole: 'hod',
    actorDepartmentId: DEPT_DAS,
    targetDepartmentId: DEPT_DAS,
    targetLevel: 200,
    lecturerDepartmentId: DEPT_CSC,
    lecturerRole: 'lecturer',
    lecturerExistingActiveLevels: [],
  });
  assert.equal(crossDept.ok, false);
  if (!crossDept.ok) {
    assert.equal(crossDept.status, 403);
    assert.match(crossDept.error, /Cross-department assignment blocked/i);
  }

  // 2. HOD managing another department blocked
  const wrongHod = validateCohortAssignment({
    actorRole: 'hod',
    actorDepartmentId: DEPT_CSC,
    targetDepartmentId: DEPT_DAS,
    targetLevel: 200,
    lecturerDepartmentId: DEPT_DAS,
    lecturerRole: 'lecturer',
    lecturerExistingActiveLevels: [],
  });
  assert.equal(wrongHod.ok, false);
  if (!wrongHod.ok) assert.equal(wrongHod.status, 403);

  // 3. Level > 400 blocked
  const level500 = validateCohortAssignment({
    actorRole: 'hod',
    actorDepartmentId: DEPT_CSC,
    targetDepartmentId: DEPT_CSC,
    targetLevel: 500,
    lecturerDepartmentId: DEPT_CSC,
    lecturerRole: 'lecturer',
    lecturerExistingActiveLevels: [],
  });
  assert.equal(level500.ok, false);
  if (!level500.ok) assert.equal(level500.status, 400);

  // 4. HOD profile cannot be assigned as a cohort level advisor (lecturers only)
  const hodAsAdvisor = validateCohortAssignment({
    actorRole: 'hod',
    actorDepartmentId: DEPT_CSC,
    targetDepartmentId: DEPT_CSC,
    targetLevel: 200,
    lecturerDepartmentId: DEPT_CSC,
    lecturerRole: 'hod',
    lecturerExistingActiveLevels: [],
  });
  assert.equal(hodAsAdvisor.ok, false);
  if (!hodAsAdvisor.ok) {
    assert.equal(hodAsAdvisor.status, 400);
    assert.match(hodAsAdvisor.error, /Only departmental lecturers/i);
  }

  // 5. Lecturer already assigned to 300L blocked from 200L until unassigned first
  const twoLevels = validateCohortAssignment({
    actorRole: 'hod',
    actorDepartmentId: DEPT_CSC,
    targetDepartmentId: DEPT_CSC,
    targetLevel: 200,
    lecturerDepartmentId: DEPT_CSC,
    lecturerRole: 'lecturer',
    lecturerExistingActiveLevels: [{ department_id: DEPT_CSC, level: 300 }],
  });
  assert.equal(twoLevels.ok, false);
  if (!twoLevels.ok) {
    assert.equal(twoLevels.status, 409);
    assert.match(twoLevels.error, /already assigned to 300 Level/i);
  }

  // 6. Valid same-department assignment
  const valid = validateCohortAssignment({
    actorRole: 'hod',
    actorDepartmentId: DEPT_SWE,
    targetDepartmentId: DEPT_SWE,
    targetLevel: 200,
    lecturerDepartmentId: DEPT_SWE,
    lecturerRole: 'lecturer',
    lecturerExistingActiveLevels: [],
  });
  assert.deepEqual(valid, { ok: true, idempotentNoOp: false });

  // 7. Idempotent re-assignment to same level
  const idempotent = validateCohortAssignment({
    actorRole: 'hod',
    actorDepartmentId: DEPT_SWE,
    targetDepartmentId: DEPT_SWE,
    targetLevel: 200,
    lecturerDepartmentId: DEPT_SWE,
    lecturerRole: 'lecturer',
    lecturerExistingActiveLevels: [{ department_id: DEPT_SWE, level: 200 }],
  });
  assert.deepEqual(idempotent, { ok: true, idempotentNoOp: true });
});

test('resolveDirectChatPermission enforces strict 5-department isolation and direct thread creation', () => {
  const dean = {
    userId: 'dean-1',
    role: 'dean' as const,
    departmentId: null,
    facultyId: FAC_1,
  };
  const hodCsc = {
    userId: 'hod-csc',
    role: 'hod' as const,
    departmentId: DEPT_CSC,
    facultyId: FAC_1,
  };
  const hodDas = {
    userId: 'hod-das',
    role: 'hod' as const,
    departmentId: DEPT_DAS,
    facultyId: FAC_1,
  };
  const lecCsc = {
    userId: 'lec-csc-300',
    role: 'lecturer' as const,
    departmentId: DEPT_CSC,
    facultyId: FAC_1,
  };
  const lecDas = {
    userId: 'lec-das-200',
    role: 'lecturer' as const,
    departmentId: DEPT_DAS,
    facultyId: FAC_1,
  };
  const studentCsc = {
    userId: 'stu-csc-300',
    role: 'student' as const,
    departmentId: DEPT_CSC,
    facultyId: FAC_1,
    assignedAdvisorId: 'lec-csc-300',
  };
  const studentDas = {
    userId: 'stu-das-200',
    role: 'student' as const,
    departmentId: DEPT_DAS,
    facultyId: FAC_1,
    assignedAdvisorId: 'lec-das-200',
  };

  // Student -> assigned same-department Level Advisor
  const stuToOwnAdv = resolveDirectChatPermission(studentCsc, lecCsc, {
    actorResolvedAdvisorId: 'lec-csc-300',
  });
  assert.deepEqual(stuToOwnAdv, {
    allowed: true,
    studentId: 'stu-csc-300',
    advisorId: 'lec-csc-300',
    chatKind: 'student_advisor',
  });

  // Student cannot treat an HOD as a level advisor
  const stuToHod = resolveDirectChatPermission(studentCsc, hodCsc, {
    actorResolvedAdvisorId: 'hod-csc',
  });
  assert.equal(stuToHod.allowed, false);

  // Student blocked from messaging another department's lecturer
  const stuToOtherDept = resolveDirectChatPermission(studentCsc, lecDas, {
    actorResolvedAdvisorId: 'lec-csc-300',
  });
  assert.equal(stuToOtherDept.allowed, false);

  // Lecturer -> assigned cohort student & own HOD allowed; cross-dept blocked
  const lecToStudent = resolveDirectChatPermission(lecCsc, studentCsc, {
    lecturerScopedStudentIds: new Set(['stu-csc-300']),
  });
  assert.deepEqual(lecToStudent, {
    allowed: true,
    studentId: 'stu-csc-300',
    advisorId: 'lec-csc-300',
    chatKind: 'student_advisor',
  });

  const lecToOwnHod = resolveDirectChatPermission(lecCsc, hodCsc);
  assert.equal(lecToOwnHod.allowed, true);

  const lecToOtherStudent = resolveDirectChatPermission(lecCsc, studentDas, {
    lecturerScopedStudentIds: new Set(['stu-csc-300']),
  });
  assert.equal(lecToOtherStudent.allowed, false);

  // HOD single-department isolation: own dept allowed, other dept blocked, Dean allowed
  assert.equal(resolveDirectChatPermission(hodCsc, lecCsc).allowed, true);
  assert.equal(resolveDirectChatPermission(hodCsc, studentCsc).allowed, true);
  assert.equal(resolveDirectChatPermission(hodCsc, dean).allowed, true);
  assert.equal(resolveDirectChatPermission(hodCsc, lecDas).allowed, false);
  assert.equal(resolveDirectChatPermission(hodCsc, studentDas).allowed, false);
  assert.equal(resolveDirectChatPermission(hodCsc, hodDas).allowed, false);

  // Dean sees & can message HODs, lecturers, and students across all 5 faculty departments
  assert.equal(resolveDirectChatPermission(dean, hodCsc).allowed, true);
  assert.equal(resolveDirectChatPermission(dean, hodDas).allowed, true);
  assert.equal(resolveDirectChatPermission(dean, lecDas).allowed, true);
  assert.equal(resolveDirectChatPermission(dean, studentCsc).allowed, true);
  assert.equal(resolveDirectChatPermission(dean, studentDas).allowed, true);

  // Dean blocked outside own faculty
  assert.equal(
    resolveDirectChatPermission(dean, {
      userId: 'other-fac-hod',
      role: 'hod',
      departmentId: 'dept-mech',
      facultyId: FAC_2,
    }).allowed,
    false
  );
});

test('schema-cache error detection and direct chat fallback ID helpers work reliably', () => {
  assert.equal(
    isSchemaCacheMissingTableError({
      code: 'PGRST205',
      message: "Could not find the table 'public.chats' in the schema cache",
    }),
    true
  );
  assert.equal(
    isSchemaCacheMissingTableError({
      code: '42P01',
      message: 'relation "public.chats" does not exist',
    }),
    true
  );
  assert.equal(
    isSchemaCacheMissingTableError({
      code: '23505',
      message: 'duplicate key value violates unique constraint',
    }),
    false
  );
  assert.equal(isSchemaCacheMissingTableError(null), false);

  const syntheticId = makeDirectChatId('user-123');
  assert.equal(syntheticId, 'direct:user-123');
  assert.equal(parseDirectChatPartnerId(syntheticId), 'user-123');
  assert.equal(parseDirectChatPartnerId('00000000-0000-0000-0000-000000000001'), null);
});

test('shouldSeedMissingRecord preserves existing test profile data without overwriting', () => {
  const existing = new Set(['profile-1', 'student-1']);
  assert.equal(shouldSeedMissingRecord(existing, 'profile-1'), false);
  assert.equal(shouldSeedMissingRecord(existing, 'student-1'), false);
  assert.equal(shouldSeedMissingRecord(existing, 'profile-2'), true);
});

test('getSupabaseConfig rejects placeholder URLs, hasSupabaseAuthCookie detects sb-* cookies, and withTimeout resolves safely', async () => {
  const prevUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const prevKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  try {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://YOUR_PROJECT.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'anon-key';
    assert.deepEqual(getSupabaseConfig(), { configured: false });

    process.env.NEXT_PUBLIC_SUPABASE_URL = 'not-a-valid-url';
    assert.deepEqual(getSupabaseConfig(), { configured: false });

    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example123.supabase.co';
    assert.deepEqual(getSupabaseConfig(), {
      configured: true,
      url: 'https://example123.supabase.co',
      publishableKey: 'anon-key',
    });
  } finally {
    if (prevUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl;
    if (prevKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = prevKey;
  }

  assert.equal(hasSupabaseAuthCookie([]), false);
  assert.equal(hasSupabaseAuthCookie([{ name: 'lasu-theme' }]), false);
  assert.equal(hasSupabaseAuthCookie([{ name: 'sb-abc-auth-token' }]), true);

  const rejectedFallback = await withTimeout(
    Promise.reject(new Error('network down')),
    50,
    'fallback'
  );
  assert.equal(rejectedFallback, 'fallback');

  const slowFallback = await withTimeout(
    new Promise<string>((resolve) => setTimeout(() => resolve('late'), 200)),
    20,
    'timed-out'
  );
  assert.equal(slowFallback, 'timed-out');
});

test('validateSingleHolderRoleTransition enforces 1 HOD per dept, 1 Dean per faculty, 1 Admin, fallback dept, and Already assigned alerts', () => {
  const validDepts = new Set([DEPT_CSC, DEPT_DAS, DEPT_SWE]);
  const staffRoster: RoleHolderSummary[] = [
    {
      id: 'admin-1',
      full_name: 'Portal Admin',
      staff_id: 'ADM-001',
      role: 'admin',
      department_id: null,
      faculty_id: null,
    },
    {
      id: 'dean-1',
      full_name: 'Prof. Dean Computing',
      staff_id: 'DEAN-001',
      role: 'dean',
      department_id: null,
      faculty_id: FAC_1,
      faculty_name: 'Computing',
    },
    {
      id: 'hod-csc',
      full_name: 'Dr. HOD CSC',
      staff_id: 'HOD-CSC',
      role: 'hod',
      department_id: DEPT_CSC,
      department_name: 'Computer Science',
      faculty_id: FAC_1,
    },
    {
      id: 'lec-csc',
      full_name: 'Dr. Lecturer CSC',
      staff_id: 'LEC-CSC',
      role: 'lecturer',
      department_id: DEPT_CSC,
      department_name: 'Computer Science',
      faculty_id: FAC_1,
    },
  ];

  // 1. Unchanged placement triggers ALREADY_ASSIGNED (no silent no-op)
  const unchanged = validateSingleHolderRoleTransition({
    actorUserId: 'admin-1',
    targetUserId: 'hod-csc',
    targetCurrentRole: 'hod',
    targetCurrentDepartmentId: DEPT_CSC,
    targetCurrentFacultyId: FAC_1,
    targetFullName: 'Dr. HOD CSC',
    nextRole: 'hod',
    nextDepartmentId: DEPT_CSC,
    nextFacultyId: FAC_1,
    existingStaff: staffRoster,
    validDepartmentIds: validDepts,
  });
  assert.equal(unchanged.ok, false);
  if (!unchanged.ok) {
    assert.equal(unchanged.code, 'ALREADY_ASSIGNED');
    assert.equal(unchanged.status, 409);
  }

  // 2. Self-Admin demotion blocked
  const selfDemote = validateSingleHolderRoleTransition({
    actorUserId: 'admin-1',
    targetUserId: 'admin-1',
    targetCurrentRole: 'admin',
    targetCurrentDepartmentId: null,
    targetCurrentFacultyId: null,
    targetFullName: 'Portal Admin',
    nextRole: 'lecturer',
    nextDepartmentId: DEPT_CSC,
    nextFacultyId: FAC_1,
    existingStaff: staffRoster,
    validDepartmentIds: validDepts,
  });
  assert.equal(selfDemote.ok, false);
  if (!selfDemote.ok) {
    assert.equal(selfDemote.code, 'SELF_ADMIN_LOCKED');
    assert.equal(selfDemote.status, 400);
  }

  // 3. Promoting/creating another Admin blocked when signed-in Admin exists
  const secondAdmin = validateSingleHolderRoleTransition({
    actorUserId: 'admin-1',
    targetUserId: 'lec-csc',
    targetCurrentRole: 'lecturer',
    targetCurrentDepartmentId: DEPT_CSC,
    targetCurrentFacultyId: FAC_1,
    targetFullName: 'Dr. Lecturer CSC',
    nextRole: 'admin',
    nextDepartmentId: null,
    nextFacultyId: null,
    existingStaff: staffRoster,
    validDepartmentIds: validDepts,
  });
  assert.equal(secondAdmin.ok, false);
  if (!secondAdmin.ok) {
    assert.equal(secondAdmin.code, 'SELF_ADMIN_LOCKED');
    assert.equal(secondAdmin.status, 409);
  }

  // 4. Occupied HOD in same department requires confirmation (without fallback dept)
  const occupiedHod = validateSingleHolderRoleTransition({
    actorUserId: 'admin-1',
    targetUserId: 'lec-csc',
    targetCurrentRole: 'lecturer',
    targetCurrentDepartmentId: DEPT_CSC,
    targetCurrentFacultyId: FAC_1,
    nextRole: 'hod',
    nextDepartmentId: DEPT_CSC,
    nextFacultyId: FAC_1,
    existingStaff: staffRoster,
    confirmedReplace: false,
    validDepartmentIds: validDepts,
  });
  assert.equal(occupiedHod.ok, false);
  if (!occupiedHod.ok) {
    assert.equal(occupiedHod.code, 'ROLE_OCCUPIED');
    assert.equal(occupiedHod.status, 409);
    assert.equal(occupiedHod.requiresFallbackDepartment, false);
    assert.equal(occupiedHod.currentHolder?.id, 'hod-csc');
  }

  // HOD in a different vacant department (DAS) succeeds immediately
  const vacantHod = validateSingleHolderRoleTransition({
    actorUserId: 'admin-1',
    targetUserId: 'lec-csc',
    targetCurrentRole: 'lecturer',
    targetCurrentDepartmentId: DEPT_CSC,
    targetCurrentFacultyId: FAC_1,
    nextRole: 'hod',
    nextDepartmentId: DEPT_DAS,
    nextFacultyId: FAC_1,
    existingStaff: staffRoster,
    confirmedReplace: false,
    validDepartmentIds: validDepts,
  });
  assert.deepEqual(vacantHod, { ok: true, displacedHolder: null });

  // Confirmed HOD replacement succeeds with displacedHolder returned
  const confirmedHodSwap = validateSingleHolderRoleTransition({
    actorUserId: 'admin-1',
    targetUserId: 'lec-csc',
    targetCurrentRole: 'lecturer',
    targetCurrentDepartmentId: DEPT_CSC,
    targetCurrentFacultyId: FAC_1,
    nextRole: 'hod',
    nextDepartmentId: DEPT_CSC,
    nextFacultyId: FAC_1,
    existingStaff: staffRoster,
    confirmedReplace: true,
    validDepartmentIds: validDepts,
  });
  assert.equal(confirmedHodSwap.ok, true);
  if (confirmedHodSwap.ok) {
    assert.equal(confirmedHodSwap.displacedHolder?.id, 'hod-csc');
  }

  // 5. Occupied Dean in same faculty requires confirmation + fallback department
  const occupiedDean = validateSingleHolderRoleTransition({
    actorUserId: 'admin-1',
    targetUserId: 'lec-csc',
    targetCurrentRole: 'lecturer',
    targetCurrentDepartmentId: DEPT_CSC,
    targetCurrentFacultyId: FAC_1,
    nextRole: 'dean',
    nextDepartmentId: null,
    nextFacultyId: FAC_1,
    existingStaff: staffRoster,
    confirmedReplace: false,
    validDepartmentIds: validDepts,
  });
  assert.equal(occupiedDean.ok, false);
  if (!occupiedDean.ok) {
    assert.equal(occupiedDean.code, 'ROLE_OCCUPIED');
    assert.equal(occupiedDean.status, 409);
    assert.equal(occupiedDean.requiresFallbackDepartment, true);
    assert.equal(occupiedDean.currentHolder?.id, 'dean-1');
  }

  // Confirmed Dean swap missing fallback department is rejected (400)
  const missingFallback = validateSingleHolderRoleTransition({
    actorUserId: 'admin-1',
    targetUserId: 'lec-csc',
    targetCurrentRole: 'lecturer',
    targetCurrentDepartmentId: DEPT_CSC,
    targetCurrentFacultyId: FAC_1,
    nextRole: 'dean',
    nextDepartmentId: null,
    nextFacultyId: FAC_1,
    existingStaff: staffRoster,
    confirmedReplace: true,
    fallbackDepartmentId: null,
    validDepartmentIds: validDepts,
  });
  assert.equal(missingFallback.ok, false);
  if (!missingFallback.ok) {
    assert.equal(missingFallback.status, 400);
    assert.equal(missingFallback.requiresFallbackDepartment, true);
  }

  // Confirmed Dean swap with valid fallback department succeeds
  const validDeanSwap = validateSingleHolderRoleTransition({
    actorUserId: 'admin-1',
    targetUserId: 'lec-csc',
    targetCurrentRole: 'lecturer',
    targetCurrentDepartmentId: DEPT_CSC,
    targetCurrentFacultyId: FAC_1,
    nextRole: 'dean',
    nextDepartmentId: null,
    nextFacultyId: FAC_1,
    existingStaff: staffRoster,
    confirmedReplace: true,
    fallbackDepartmentId: DEPT_DAS,
    validDepartmentIds: validDepts,
  });
  assert.equal(validDeanSwap.ok, true);
  if (validDeanSwap.ok) {
    assert.equal(validDeanSwap.displacedHolder?.id, 'dean-1');
  }
});

test('validateInitialLevelCohortSlot blocks already-assigned classes with 409 LEVEL_OCCUPIED and allows open slots', () => {
  const classes = [
    {
      department_id: DEPT_CSC,
      level: 100,
      assigned_advisor_id: 'lec-100',
      assigned_advisor_name: 'Dr. Adaeze',
    },
    {
      department_id: DEPT_CSC,
      level: 200,
      assigned_advisor_id: null,
      assigned_advisor_name: null,
    },
  ];

  const occupied = validateInitialLevelCohortSlot({
    departmentId: DEPT_CSC,
    departmentName: 'Computer Science',
    level: 100,
    existingClasses: classes,
  });
  assert.equal(occupied.ok, false);
  if (!occupied.ok) {
    assert.equal(occupied.code, 'LEVEL_OCCUPIED');
    assert.equal(occupied.status, 409);
    assert.equal(occupied.title, 'Already assigned');
  }

  const openSlot = validateInitialLevelCohortSlot({
    departmentId: DEPT_CSC,
    departmentName: 'Computer Science',
    level: 200,
    existingClasses: classes,
  });
  assert.deepEqual(openSlot, { ok: true });

  const unassignedSkip = validateInitialLevelCohortSlot({
    departmentId: DEPT_CSC,
    departmentName: 'Computer Science',
    level: null,
    existingClasses: classes,
  });
  assert.deepEqual(unassignedSkip, { ok: true });
});

test('resolveDirectChatPermission blocks self-messaging for every role and limits students strictly to their current direct lecturer advisor', () => {
  const selfActors = [
    { userId: 'u-stu', role: 'student' as const, departmentId: DEPT_CSC, facultyId: FAC_1, assignedAdvisorId: 'u-stu' },
    { userId: 'u-lec', role: 'lecturer' as const, departmentId: DEPT_CSC, facultyId: FAC_1 },
    { userId: 'u-hod', role: 'hod' as const, departmentId: DEPT_CSC, facultyId: FAC_1 },
    { userId: 'u-dean', role: 'dean' as const, departmentId: null, facultyId: FAC_1 },
    { userId: 'u-adm', role: 'admin' as const, departmentId: null, facultyId: null },
  ];

  for (const actor of selfActors) {
    const res = resolveDirectChatPermission(actor, actor, {
      actorResolvedAdvisorId: actor.userId,
      lecturerScopedStudentIds: new Set([actor.userId]),
    });
    assert.equal(res.allowed, false, `expected self-messaging blocked for ${actor.role}`);
    if (!res.allowed) {
      assert.equal(res.reason, 'You cannot send a message to yourself.');
    }
  }

  const student = {
    userId: 'stu-300',
    role: 'student' as const,
    departmentId: DEPT_CSC,
    facultyId: FAC_1,
    assignedAdvisorId: 'lec-300',
  };
  const currentAdvisor = {
    userId: 'lec-300',
    role: 'lecturer' as const,
    departmentId: DEPT_CSC,
    facultyId: FAC_1,
  };
  const formerOrOtherCohortLecturer = {
    userId: 'lec-100',
    role: 'lecturer' as const,
    departmentId: DEPT_CSC,
    facultyId: FAC_1,
  };
  const peerStudent = {
    userId: 'stu-300-b',
    role: 'student' as const,
    departmentId: DEPT_CSC,
    facultyId: FAC_1,
  };
  const dean = {
    userId: 'dean-1',
    role: 'dean' as const,
    departmentId: null,
    facultyId: FAC_1,
  };
  const admin = {
    userId: 'admin-1',
    role: 'admin' as const,
    departmentId: null,
    facultyId: null,
  };

  assert.equal(
    resolveDirectChatPermission(student, currentAdvisor, {
      actorResolvedAdvisorId: 'lec-300',
    }).allowed,
    true
  );
  assert.equal(
    resolveDirectChatPermission(student, formerOrOtherCohortLecturer, {
      actorResolvedAdvisorId: 'lec-300',
    }).allowed,
    false
  );
  assert.equal(
    resolveDirectChatPermission(student, peerStudent, {
      actorResolvedAdvisorId: 'lec-300',
    }).allowed,
    false
  );
  assert.equal(
    resolveDirectChatPermission(student, dean, {
      actorResolvedAdvisorId: 'lec-300',
    }).allowed,
    false
  );
  assert.equal(
    resolveDirectChatPermission(student, admin, {
      actorResolvedAdvisorId: 'lec-300',
    }).allowed,
    false
  );
  // Even if assignedAdvisorId wasn't resolved yet (unassigned cohort), student cannot message anyone
  assert.equal(
    resolveDirectChatPermission(
      { ...student, assignedAdvisorId: null },
      currentAdvisor,
      { actorResolvedAdvisorId: null }
    ).allowed,
    false
  );
});

test('DEMO_STAFF, DEMO_COHORT_PLAN, and DEMO_STUDENTS enforce 1 lecturer per cohort/course and single-holder role cardinality', () => {
  const staffByKey = new Map(DEMO_STAFF.map((s) => [s.key, s]));

  // 1. Single-holder roles: <= 1 HOD per dept, <= 1 Dean, <= 1 Admin
  const hodDepts = new Set<string>();
  let deanCount = 0;
  let adminCount = 0;
  for (const s of DEMO_STAFF) {
    if (s.role === 'hod') {
      assert.ok(s.deptCode, `HOD ${s.key} must have a department`);
      assert.equal(hodDepts.has(s.deptCode), false, `Duplicate HOD in ${s.deptCode}`);
      hodDepts.add(s.deptCode);
    } else if (s.role === 'dean') {
      deanCount += 1;
    } else if (s.role === 'admin') {
      adminCount += 1;
    }
  }
  assert.ok(deanCount <= 1, `Expected at most 1 Dean in test seed, found ${deanCount}`);
  assert.ok(adminCount <= 1, `Expected at most 1 Admin in test seed, found ${adminCount}`);

  // 2. Cohort assignments: max 1 lecturer per (deptCode, level) AND max 1 cohort per lecturer
  const seenCohorts = new Set<string>();
  const seenLecturers = new Set<string>();
  const cohortToLecturer = new Map<string, string>();

  for (const entry of DEMO_COHORT_PLAN) {
    const cohortKey = `${entry.deptCode}:${entry.level}`;
    assert.equal(
      seenCohorts.has(cohortKey),
      false,
      `Cohort ${cohortKey} has more than one assigned lecturer`
    );
    seenCohorts.add(cohortKey);

    assert.equal(
      seenLecturers.has(entry.lecturerKey),
      false,
      `Lecturer ${entry.lecturerKey} is assigned to more than one cohort`
    );
    seenLecturers.add(entry.lecturerKey);

    const staff = staffByKey.get(entry.lecturerKey);
    assert.ok(staff, `Missing staff entry for ${entry.lecturerKey}`);
    assert.equal(staff.role, 'lecturer', `${entry.lecturerKey} must have role 'lecturer'`);
    assert.equal(
      staff.deptCode,
      entry.deptCode,
      `Lecturer ${entry.lecturerKey} dept ${staff.deptCode} must match cohort dept ${entry.deptCode}`
    );

    cohortToLecturer.set(cohortKey, entry.lecturerKey);
  }

  // 3. Students align with their exact cohort lecturer (or null when cohort is unassigned)
  for (const stu of DEMO_STUDENTS) {
    const cappedLevel = Math.min(400, stu.level);
    const expectedLecturer = cohortToLecturer.get(`${stu.deptCode}:${cappedLevel}`) ?? null;
    assert.equal(
      stu.advisorKey,
      expectedLecturer,
      `Student ${stu.key} (${stu.deptCode} ${stu.level}L) advisorKey=${stu.advisorKey} does not match cohort plan ${expectedLecturer}`
    );
  }
});
