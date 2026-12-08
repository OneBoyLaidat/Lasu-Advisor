import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveDirectChatPermission,
  validateCohortAssignment,
} from '../lib/scope';

const FAC_1 = 'fac-computing';
const FAC_2 = 'fac-engineering';
const DEPT_CSC = 'dept-csc';
const DEPT_DAS = 'dept-das';
const DEPT_SWE = 'dept-swe';

test('validateCohortAssignment enforces same-department matching, 100L-400L bounds, and 1-level-per-lecturer', () => {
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

  // 4. Lecturer already assigned to 300L blocked from 200L until unassigned first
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

  // 5. Valid same-department assignment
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

  // 6. Idempotent re-assignment to same level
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
