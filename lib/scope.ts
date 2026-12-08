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
    return { allowed: false, reason: 'Cannot start a chat with yourself.' };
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
