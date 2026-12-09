import type { Role } from './types';

export type ScopeActor = {
  userId: string;
  role: Role;
  departmentId: string | null;
  facultyId: string | null;
};

export type ScopeTarget = {
  userId: string;
  role: Role;
  departmentId: string | null;
  facultyId: string | null;
  assignedAdvisorId?: string | null;
};

/**
 * Validates whether a lecturer assignment to a department cohort level is allowed.
 * Enforces:
 * - Level between 100 and 400
 * - Strict same-department match (lecturer.departmentId === cohortDepartmentId)
 * - Max 1 active level per lecturer (must unassign prior level first)
 */
export function validateCohortAssignment(params: {
  actorRole: Role;
  actorDepartmentId: string | null;
  targetDepartmentId: string;
  targetLevel: number;
  lecturerDepartmentId: string | null;
  lecturerRole: Role;
  lecturerExistingActiveLevels: Array<{ department_id: string; level: number }>;
}): { ok: true; idempotentNoOp: boolean } | { ok: false; status: number; error: string } {
  if (params.actorRole !== 'hod') {
    return {
      ok: false,
      status: 403,
      error: 'Only a Head of Department may assign or reassign cohort level advisors.',
    };
  }

  if (!params.actorDepartmentId || params.actorDepartmentId !== params.targetDepartmentId) {
    return {
      ok: false,
      status: 403,
      error: 'Heads of Department can only manage cohorts in their own department.',
    };
  }

  if (![100, 200, 300, 400].includes(params.targetLevel)) {
    return {
      ok: false,
      status: 400,
      error: 'Select a valid cohort level (100 – 400 Level).',
    };
  }

  if (params.lecturerRole !== 'lecturer') {
    return {
      ok: false,
      status: 400,
      error: 'Only departmental lecturers may be assigned as cohort level advisors.',
    };
  }

  if (!params.lecturerDepartmentId || params.lecturerDepartmentId !== params.targetDepartmentId) {
    return {
      ok: false,
      status: 403,
      error:
        'Cross-department assignment blocked: lecturer and cohort must belong to the same department.',
    };
  }

  const sameLevel = params.lecturerExistingActiveLevels.some(
    (a) =>
      a.department_id === params.targetDepartmentId && a.level === params.targetLevel
  );
  const otherLevel = params.lecturerExistingActiveLevels.find(
    (a) =>
      a.department_id !== params.targetDepartmentId || a.level !== params.targetLevel
  );

  if (otherLevel) {
    return {
      ok: false,
      status: 409,
      error: `This lecturer is already assigned to ${otherLevel.level} Level. Unassign them from ${otherLevel.level} Level first.`,
    };
  }

  return { ok: true, idempotentNoOp: sameLevel };
}

export type StaffRole = Exclude<Role, 'student'>;

export type RoleHolderSummary = {
  id: string;
  full_name: string;
  staff_id: string | null;
  email?: string | null;
  role: StaffRole;
  department_id: string | null;
  department_name?: string | null;
  faculty_id: string | null;
  faculty_name?: string | null;
};

export type RoleValidationConflictCode =
  | 'ALREADY_ASSIGNED'
  | 'SELF_ADMIN_LOCKED'
  | 'ROLE_OCCUPIED'
  | 'LEVEL_OCCUPIED'
  | 'VALIDATION_ERROR';

export type RoleTransitionValidationResult =
  | {
      ok: true;
      displacedHolder: RoleHolderSummary | null;
    }
  | {
      ok: false;
      code: RoleValidationConflictCode;
      status: number;
      title: string;
      message: string;
      currentHolder?: RoleHolderSummary;
      requiresFallbackDepartment?: boolean;
    };

/**
 * Validates single-holder role cardinality across Admin/Staff updates & provisioning:
 * - At most 1 HOD per department
 * - At most 1 Dean per faculty
 * - At most 1 Portal Admin university-wide (and signed-in Admin cannot displace self)
 * - No silent no-op saves when role + department/faculty already match
 */
export function validateSingleHolderRoleTransition(params: {
  actorUserId: string;
  targetUserId?: string | null;
  targetCurrentRole?: Role | null;
  targetCurrentDepartmentId?: string | null;
  targetCurrentFacultyId?: string | null;
  targetFullName?: string | null;
  nextRole: StaffRole;
  nextDepartmentId: string | null;
  nextFacultyId: string | null;
  existingStaff: ReadonlyArray<RoleHolderSummary>;
  confirmedReplace?: boolean;
  fallbackDepartmentId?: string | null;
  validDepartmentIds?: ReadonlySet<string>;
}): RoleTransitionValidationResult {
  const {
    actorUserId,
    targetUserId,
    targetCurrentRole,
    targetCurrentDepartmentId,
    targetCurrentFacultyId,
    targetFullName,
    nextRole,
    nextDepartmentId,
    nextFacultyId,
    existingStaff,
    confirmedReplace = false,
    fallbackDepartmentId = null,
    validDepartmentIds,
  } = params;

  const normalizedNextDept =
    nextRole === 'lecturer' || nextRole === 'hod' ? nextDepartmentId || null : null;
  const normalizedNextFac = nextRole === 'admin' ? null : nextFacultyId || null;

  if ((nextRole === 'lecturer' || nextRole === 'hod') && !normalizedNextDept) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      status: 400,
      title: 'Department required',
      message:
        nextRole === 'hod'
          ? 'Select the department this Head of Department will lead.'
          : 'Select a department for this Lecturer.',
    };
  }

  if (nextRole === 'dean' && !normalizedNextFac) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      status: 400,
      title: 'Faculty required',
      message: 'Select the faculty this Dean will oversee.',
    };
  }

  // 1. Detect unchanged / already-assigned target state (never silently fail)
  if (targetUserId && targetCurrentRole === nextRole) {
    const unchanged =
      nextRole === 'admin' ||
      (nextRole === 'dean' && (targetCurrentFacultyId || null) === normalizedNextFac) ||
      ((nextRole === 'lecturer' || nextRole === 'hod') &&
        (targetCurrentDepartmentId || null) === normalizedNextDept);

    if (unchanged) {
      const label = targetFullName?.trim() || 'This staff member';
      const roleWord =
        nextRole === 'hod'
          ? 'Head of Department'
          : nextRole === 'dean'
            ? 'Faculty Dean'
            : nextRole === 'admin'
              ? 'Portal Administrator'
              : 'Lecturer';
      return {
        ok: false,
        code: 'ALREADY_ASSIGNED',
        status: 409,
        title: 'Already assigned',
        message: `${label} is already assigned as ${roleWord} for this placement. Change their role or placement before saving.`,
      };
    }
  }

  // 2. Protect active Admin from self-demotion
  if (targetUserId && targetUserId === actorUserId && nextRole !== 'admin') {
    return {
      ok: false,
      code: 'SELF_ADMIN_LOCKED',
      status: 400,
      title: 'Active Admin session protected',
      message:
        'You cannot remove your own Administrator role while signed in to the admin console.',
    };
  }

  // 3. Enforce single Portal Admin (and block replacing signed-in Admin)
  if (nextRole === 'admin') {
    const existingAdmin = existingStaff.find(
      (s) => s.role === 'admin' && s.id !== targetUserId
    );
    if (existingAdmin) {
      const isOwnSession = existingAdmin.id === actorUserId;
      return {
        ok: false,
        code: 'SELF_ADMIN_LOCKED',
        status: 409,
        title: 'Already assigned',
        message: isOwnSession
          ? `${existingAdmin.full_name} (${existingAdmin.staff_id || 'Admin'}) is currently the sole Portal Administrator. Replacing your own active Admin session is blocked.`
          : `${existingAdmin.full_name} (${existingAdmin.staff_id || 'Admin'}) is already the sole Portal Administrator. Only one Admin is allowed.`,
        currentHolder: existingAdmin,
      };
    }
    return { ok: true, displacedHolder: null };
  }

  // 4. Enforce single HOD per department
  if (nextRole === 'hod' && normalizedNextDept) {
    const existingHod = existingStaff.find(
      (s) =>
        s.role === 'hod' &&
        s.department_id === normalizedNextDept &&
        s.id !== targetUserId
    );
    if (existingHod && !confirmedReplace) {
      const deptLabel = existingHod.department_name || 'this department';
      return {
        ok: false,
        code: 'ROLE_OCCUPIED',
        status: 409,
        title: 'HOD role already assigned',
        message: `${existingHod.full_name} (${existingHod.staff_id || 'Staff'}) is currently the Head of Department for ${deptLabel}. Continuing will remove their HOD role and return them to regular Lecturer.`,
        currentHolder: existingHod,
        requiresFallbackDepartment: false,
      };
    }
    return { ok: true, displacedHolder: existingHod ?? null };
  }

  // 5. Enforce single Dean per faculty (requires fallback department when demoting Dean -> Lecturer)
  if (nextRole === 'dean' && normalizedNextFac) {
    const existingDean = existingStaff.find(
      (s) =>
        s.role === 'dean' &&
        s.faculty_id === normalizedNextFac &&
        s.id !== targetUserId
    );
    if (existingDean) {
      const facLabel = existingDean.faculty_name || 'this faculty';
      if (!confirmedReplace) {
        return {
          ok: false,
          code: 'ROLE_OCCUPIED',
          status: 409,
          title: 'Faculty Dean already assigned',
          message: `${existingDean.full_name} (${existingDean.staff_id || 'Staff'}) is currently the Dean of ${facLabel}. Continuing will lift their Dean role and return them to regular Lecturer in the department you select.`,
          currentHolder: existingDean,
          requiresFallbackDepartment: true,
        };
      }

      const trimmedFallback = fallbackDepartmentId?.trim() || '';
      if (
        !trimmedFallback ||
        (validDepartmentIds && !validDepartmentIds.has(trimmedFallback))
      ) {
        return {
          ok: false,
          code: 'ROLE_OCCUPIED',
          status: 400,
          title: 'Fallback department required',
          message: `Select a valid department for ${existingDean.full_name} before returning them to regular Lecturer.`,
          currentHolder: existingDean,
          requiresFallbackDepartment: true,
        };
      }
    }
    return { ok: true, displacedHolder: existingDean ?? null };
  }

  return { ok: true, displacedHolder: null };
}

/**
 * Checks whether an initial level cohort slot (100L-400L) during staff creation
 * is already assigned to an active level advisor, preventing silent overwrites.
 */
export function validateInitialLevelCohortSlot(params: {
  departmentId: string | null;
  departmentName?: string | null;
  level: number | null;
  existingClasses: ReadonlyArray<{
    department_id: string;
    level: number;
    assigned_advisor_id: string | null;
    assigned_advisor_name: string | null;
  }>;
}):
  | { ok: true }
  | {
      ok: false;
      code: 'LEVEL_OCCUPIED' | 'VALIDATION_ERROR';
      status: number;
      title: string;
      message: string;
    } {
  const { departmentId, departmentName, level, existingClasses } = params;
  if (!level) return { ok: true };
  if (![100, 200, 300, 400].includes(level)) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      status: 400,
      title: 'Invalid cohort level',
      message: 'Initial cohort level must be between 100 and 400 Level.',
    };
  }
  if (!departmentId) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      status: 400,
      title: 'Department required',
      message: 'Select a department before assigning an initial level cohort.',
    };
  }

  const occupied = existingClasses.find(
    (c) =>
      c.department_id === departmentId &&
      c.level === level &&
      Boolean(c.assigned_advisor_id)
  );
  if (occupied) {
    return {
      ok: false,
      code: 'LEVEL_OCCUPIED',
      status: 409,
      title: 'Already assigned',
      message: `${occupied.assigned_advisor_name || 'A lecturer'} is already assigned as the ${level} Level advisor for ${departmentName || 'this department'}. Create this staff member as an Unassigned Lecturer or ask the HOD to unassign ${level}L first.`,
    };
  }

  return { ok: true };
}

/**
 * Validates whether an actor can initiate or send a direct message to a target user,
 * and returns the chat row orientation & kind (`student_advisor` vs `staff`).
 */
export function resolveDirectChatPermission(
  actor: ScopeActor,
  target: ScopeTarget,
  options?: {
    actorResolvedAdvisorId?: string | null;
    lecturerScopedStudentIds?: ReadonlySet<string>;
  }
):
  | {
      allowed: true;
      studentId: string;
      advisorId: string;
      chatKind: 'student_advisor' | 'staff';
    }
  | { allowed: false; reason: string } {
  if (!actor.userId || !target.userId || actor.userId === target.userId) {
    return { allowed: false, reason: 'You cannot send a message to yourself.' };
  }

  const sameDepartment =
    Boolean(actor.departmentId) &&
    Boolean(target.departmentId) &&
    actor.departmentId === target.departmentId;
  const sameFaculty =
    Boolean(actor.facultyId) &&
    Boolean(target.facultyId) &&
    actor.facultyId === target.facultyId;

  if (actor.role === 'student') {
    const isResolvedAdvisor =
      Boolean(options?.actorResolvedAdvisorId) &&
      options?.actorResolvedAdvisorId === target.userId;
    if (
      target.role === 'lecturer' &&
      sameDepartment &&
      isResolvedAdvisor
    ) {
      return {
        allowed: true,
        studentId: actor.userId,
        advisorId: target.userId,
        chatKind: 'student_advisor',
      };
    }
    return {
      allowed: false,
      reason:
        'Students may only message their currently assigned same-department Level Advisor.',
    };
  }

  if (actor.role === 'lecturer') {
    if (!sameDepartment) {
      return {
        allowed: false,
        reason: 'Lecturers can only message students and the HOD in their own department.',
      };
    }
    if (target.role === 'student') {
      const inScope =
        Boolean(options?.lecturerScopedStudentIds?.has(target.userId)) ||
        target.assignedAdvisorId === actor.userId;
      if (inScope) {
        return {
          allowed: true,
          studentId: target.userId,
          advisorId: actor.userId,
          chatKind: 'student_advisor',
        };
      }
      return {
        allowed: false,
        reason: 'This student is outside your assigned cohort level.',
      };
    }
    if (target.role === 'hod') {
      return {
        allowed: true,
        studentId: actor.userId,
        advisorId: target.userId,
        chatKind: 'staff',
      };
    }
    return {
      allowed: false,
      reason: 'Recipient is outside your departmental communication scope.',
    };
  }

  if (actor.role === 'hod') {
    if ((target.role === 'student' || target.role === 'lecturer') && sameDepartment) {
      return {
        allowed: true,
        studentId: actor.userId,
        advisorId: target.userId,
        chatKind: 'staff',
      };
    }
    if (target.role === 'dean' && sameFaculty) {
      return {
        allowed: true,
        studentId: actor.userId,
        advisorId: target.userId,
        chatKind: 'staff',
      };
    }
    return {
      allowed: false,
      reason:
        'Heads of Department can only message lecturers and students in their own department, or their Faculty Dean.',
    };
  }

  if (actor.role === 'dean') {
    if (
      sameFaculty &&
      (target.role === 'hod' || target.role === 'lecturer' || target.role === 'student')
    ) {
      return {
        allowed: true,
        studentId: actor.userId,
        advisorId: target.userId,
        chatKind: 'staff',
      };
    }
    return {
      allowed: false,
      reason: 'Faculty Deans can only message HODs, lecturers, and students in their faculty.',
    };
  }

  if (actor.role === 'admin') {
    return {
      allowed: true,
      studentId: actor.userId,
      advisorId: target.userId,
      chatKind: 'staff',
    };
  }

  return { allowed: false, reason: 'Unauthorized role.' };
}

export const DIRECT_CHAT_PREFIX = 'direct:';

export function makeDirectChatId(partnerUserId: string): string {
  return `${DIRECT_CHAT_PREFIX}${partnerUserId}`;
}

export function parseDirectChatPartnerId(chatId: string): string | null {
  const trimmed = chatId.trim();
  if (!trimmed.startsWith(DIRECT_CHAT_PREFIX)) return null;
  const partnerId = trimmed.slice(DIRECT_CHAT_PREFIX.length).trim();
  return partnerId.length > 0 ? partnerId : null;
}

export function isSchemaCacheMissingTableError(
  error:
    | {
        code?: string | null;
        message?: string | null;
        details?: string | null;
        hint?: string | null;
      }
    | null
    | undefined,
  tableName = 'chats'
): boolean {
  if (!error) return false;
  if (error.code === 'PGRST205' || error.code === '42P01') return true;
  const combined = [error.message, error.details, error.hint]
    .filter(Boolean)
    .join(' ');
  if (!combined) return false;
  if (/schema cache/i.test(combined) || /could not find the table/i.test(combined)) {
    return true;
  }
  const escaped = tableName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`relation\\s+["']?(?:public\\.)?${escaped}["']?\\s+does not exist`, 'i').test(
    combined
  );
}
