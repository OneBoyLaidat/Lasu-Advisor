'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import {
  validateInitialLevelCohortSlot,
  validateSingleHolderRoleTransition,
  type RoleHolderSummary,
  type StaffRole,
} from '@/lib/scope';
import type {
  AdminStatsSummary,
  DepartmentClassOption,
  DepartmentOption,
  FacultyOption,
  StaffMemberRecord,
  StaffPositionFilter,
} from '@/lib/types';
import { Icon } from './icons';
import { RoleReassignConfirmModal, ValidationAlertModal } from './role-action-modals';

const ROLE_LABELS: Record<StaffRole, string> = {
  lecturer: 'Lecturer / Level Advisor',
  hod: 'Head of Department (HOD)',
  dean: 'Faculty Dean',
  admin: 'Portal Administrator',
};

const POSITION_LABELS: Record<StaffMemberRecord['advisor_position'], string> = {
  level_advisor: 'Level Advisor',
  unassigned_lecturer: 'Unassigned Lecturer',
  hod: 'Head of Department',
  dean: 'Faculty Dean',
  admin: 'Administrator',
};

type AlertDialogState = {
  title: string;
  message: string;
  detail?: string | null;
  tone?: 'warning' | 'danger' | 'info';
} | null;

type ReassignDialogState = {
  kind: 'inline_update' | 'create_staff';
  title: string;
  description: string;
  currentHolder: RoleHolderSummary;
  newAssigneeName: string;
  newAssigneeStaffId?: string | null;
  newRole: StaffRole;
  targetDepartmentId: string | null;
  targetFacultyId: string | null;
  requiresFallbackDepartment: boolean;
  fallbackDepartmentId: string;
  consequenceNote?: string;
  member?: StaffMemberRecord;
  draft?: { role: StaffRole; department_id: string; faculty_id: string };
} | null;

function toRoleHolders(list: ReadonlyArray<StaffMemberRecord>): RoleHolderSummary[] {
  return list.map((s) => ({
    id: s.id,
    full_name: s.full_name,
    staff_id: s.staff_id,
    email: s.email,
    role: s.role,
    department_id: s.department_id,
    department_name: s.department_name,
    faculty_id: s.faculty_id,
    faculty_name: s.faculty_name,
  }));
}

function recomputeAdminStats(
  prevStats: AdminStatsSummary,
  nextStaff: ReadonlyArray<StaffMemberRecord>,
  nextFacultiesCount: number,
  nextDepartmentsCount: number,
  nextClasses: ReadonlyArray<DepartmentClassOption>
): AdminStatsSummary {
  return {
    ...prevStats,
    staff: nextStaff.length,
    deans: nextStaff.filter((s) => s.role === 'dean').length,
    hods: nextStaff.filter((s) => s.role === 'hod').length,
    admins: nextStaff.filter((s) => s.role === 'admin').length,
    level_advisors: nextStaff.filter((s) => s.advisor_position === 'level_advisor').length,
    unassigned_lecturers: nextStaff.filter(
      (s) => s.advisor_position === 'unassigned_lecturer'
    ).length,
    faculties: nextFacultiesCount,
    departments: nextDepartmentsCount,
    classes: nextClasses.filter((c) => c.is_active).length,
  };
}

function buildAssignedClassLabel(params: {
  role: StaffRole;
  departmentName: string | null;
  facultyName: string | null;
  assignedLevels: number[];
}): string {
  const { role, departmentName, facultyName, assignedLevels } = params;
  if (role === 'lecturer') {
    if (assignedLevels.length > 0) {
      return `${departmentName || 'Department'} · ${assignedLevels.map((l) => `${l}L`).join(', ')}`;
    }
    return `${departmentName || 'Department'} · Unassigned`;
  }
  if (role === 'hod') {
    return `${departmentName || 'Department'} (All levels)`;
  }
  if (role === 'dean') {
    return facultyName || 'Assigned Faculty';
  }
  return 'University-wide';
}

export function AdminConsole({
  currentUserId,
  initialStats,
  initialStaff,
  initialFaculties,
  initialDepartments,
  initialClasses,
  mode = 'dashboard',
}: {
  currentUserId?: string;
  initialStats: AdminStatsSummary;
  initialStaff: StaffMemberRecord[];
  initialFaculties: FacultyOption[];
  initialDepartments: DepartmentOption[];
  initialClasses: DepartmentClassOption[];
  mode?: 'dashboard' | 'staff_page';
}) {
  const [stats, setStats] = useState<AdminStatsSummary>(initialStats);
  const [staff, setStaff] = useState<StaffMemberRecord[]>(initialStaff);
  const [faculties, setFaculties] = useState<FacultyOption[]>(initialFaculties);
  const [departments, setDepartments] =
    useState<DepartmentOption[]>(initialDepartments);
  const [classes, setClasses] = useState<DepartmentClassOption[]>(initialClasses);

  // Filters for Staff & User Table
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [deptFilter, setDeptFilter] = useState<string>('all');

  // Provision User Modal state (with Progressive Disclosure)
  const [provisionOpen, setProvisionOpen] = useState(false);
  const [advancedCreateOpen, setAdvancedCreateOpen] = useState(false);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [staffId, setStaffId] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<StaffRole>('lecturer');
  const [facultyId, setFacultyId] = useState<string>(initialFaculties[0]?.id ?? '');
  const [departmentId, setDepartmentId] = useState<string>(
    initialDepartments[0]?.id ?? ''
  );
  const [initialLevel, setInitialLevel] = useState<string>('');
  const [creating, setCreating] = useState(false);

  // Organizational Hierarchy Modal / Drawer state
  const [hierarchyOpen, setHierarchyOpen] = useState(false);
  const [hierarchyTab, setHierarchyTab] = useState<'faculties' | 'departments' | 'classes'>(
    'departments'
  );
  const [newFacultyName, setNewFacultyName] = useState('');
  const [newDeptName, setNewDeptName] = useState('');
  const [newDeptCode, setNewDeptCode] = useState('');
  const [newDeptFacultyId, setNewDeptFacultyId] = useState<string>(
    initialFaculties[0]?.id ?? ''
  );
  const [newClassDeptId, setNewClassDeptId] = useState<string>(
    initialDepartments[0]?.id ?? ''
  );
  const [newClassLevel, setNewClassLevel] = useState<string>('100');
  const [hierarchyBusy, setHierarchyBusy] = useState(false);
  const [hierarchyStatus, setHierarchyStatus] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Inline Staff Assignment Row Edits
  const [rowEdits, setRowEdits] = useState<
    Record<string, { role: StaffRole; department_id: string; faculty_id: string }>
  >({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [directoryStatus, setDirectoryStatus] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Shared Alert & Reassignment Confirmation Modals
  const [alertDialog, setAlertDialog] = useState<AlertDialogState>(null);
  const [reassignDialog, setReassignDialog] = useState<ReassignDialogState>(null);

  const actorUserId = useMemo(
    () => currentUserId || staff.find((s) => s.role === 'admin')?.id || '',
    [currentUserId, staff]
  );

  const filteredCreateDepartments = useMemo(() => {
    if (!facultyId) return departments;
    const matches = departments.filter((d) => d.faculty_id === facultyId);
    return matches.length > 0 ? matches : departments;
  }, [departments, facultyId]);

  const roleHolders = useMemo(() => toRoleHolders(staff), [staff]);

  const currentHodForCreateDept = useMemo(
    () =>
      staff.find(
        (s) => s.role === 'hod' && s.department_id === departmentId
      ) ?? null,
    [staff, departmentId]
  );

  const currentDeanForCreateFaculty = useMemo(
    () =>
      staff.find((s) => s.role === 'dean' && s.faculty_id === facultyId) ?? null,
    [staff, facultyId]
  );

  const currentPortalAdmin = useMemo(
    () => staff.find((s) => s.role === 'admin') ?? null,
    [staff]
  );

  const createLevelOptions = useMemo(() => {
    return [100, 200, 300, 400].map((lvl) => {
      const cls = classes.find(
        (c) => c.department_id === departmentId && c.level === lvl
      );
      return {
        level: lvl,
        advisorName: cls?.assigned_advisor_name ?? null,
        occupied: Boolean(cls?.assigned_advisor_id),
      };
    });
  }, [classes, departmentId]);

  const selectedCreateDeptName =
    departments.find((d) => d.id === departmentId)?.name ?? 'Selected department';

  const createRolePlacementSummary = useMemo(() => {
    if (role === 'admin') {
      return 'Role: Portal Administrator · University-wide';
    }
    if (role === 'dean') {
      const facName =
        faculties.find((f) => f.id === facultyId)?.name ?? 'Selected faculty';
      return `Role: Faculty Dean · ${facName}`;
    }
    if (role === 'hod') {
      return `Role: Head of Department · ${selectedCreateDeptName}`;
    }
    if (initialLevel) {
      return `Role: Lecturer · ${selectedCreateDeptName} (${initialLevel}L Advisor)`;
    }
    return `Default: Regular Lecturer (${selectedCreateDeptName} · Unassigned)`;
  }, [role, faculties, facultyId, selectedCreateDeptName, initialLevel]);

  const filteredStaff = useMemo(() => {
    const q = search.trim().toLowerCase();
    return staff.filter((member) => {
      if (roleFilter !== 'all') {
        if (roleFilter === 'level_advisor') {
          if (member.advisor_position !== 'level_advisor') return false;
        } else if (roleFilter === 'unassigned_lecturer') {
          if (member.advisor_position !== 'unassigned_lecturer') return false;
        } else if (member.role !== roleFilter) {
          return false;
        }
      }

      if (deptFilter !== 'all' && member.department_id !== deptFilter) {
        return false;
      }

      if (!q) return true;
      return (
        member.full_name.toLowerCase().includes(q) ||
        member.email.toLowerCase().includes(q) ||
        member.staff_id.toLowerCase().includes(q) ||
        (member.department_name || '').toLowerCase().includes(q) ||
        member.assigned_class_label.toLowerCase().includes(q)
      );
    });
  }, [staff, search, roleFilter, deptFilter]);

  function applyPayload(data: {
    stats?: AdminStatsSummary;
    staff?: StaffMemberRecord[];
    faculties?: FacultyOption[];
    departments?: DepartmentOption[];
    classes?: DepartmentClassOption[];
  }) {
    if (data.stats) setStats(data.stats);
    if (data.staff) setStaff(data.staff);
    if (data.faculties) setFaculties(data.faculties);
    if (data.departments) setDepartments(data.departments);
    if (data.classes) setClasses(data.classes);
  }

  function resetCreateFormFields() {
    setFullName('');
    setEmail('');
    setStaffId('');
    setPassword('');
    setRole('lecturer');
    setInitialLevel('');
    setAdvancedCreateOpen(false);
    const defaultFac = faculties[0]?.id ?? '';
    setFacultyId(defaultFac);
    const defaultDept =
      departments.find((d) => d.faculty_id === defaultFac)?.id ??
      departments[0]?.id ??
      '';
    setDepartmentId(defaultDept);
  }

  function buildOptimisticStaffStateAfterMutation(params: {
    baseStaff: StaffMemberRecord[];
    baseStats: AdminStatsSummary;
    baseClasses: DepartmentClassOption[];
    targetUserId: string;
    nextRole: StaffRole;
    nextDepartmentId: string | null;
    nextFacultyId: string | null;
    displacedHolderId?: string | null;
    displacedFallbackDeptId?: string | null;
  }) {
    const {
      baseStaff,
      baseStats,
      baseClasses,
      targetUserId,
      nextRole,
      nextDepartmentId,
      nextFacultyId,
      displacedHolderId,
      displacedFallbackDeptId,
    } = params;

    const deptObj = nextDepartmentId
      ? departments.find((d) => d.id === nextDepartmentId) ?? null
      : null;
    const facName =
      nextRole === 'admin'
        ? null
        : deptObj
          ? faculties.find((f) => f.id === deptObj.faculty_id)?.name ?? null
          : nextFacultyId
            ? faculties.find((f) => f.id === nextFacultyId)?.name ?? null
            : null;
    const resolvedFacId =
      nextRole === 'admin' ? null : deptObj?.faculty_id ?? nextFacultyId ?? null;
    const resolvedDeptId =
      nextRole === 'lecturer' || nextRole === 'hod' ? nextDepartmentId : null;

    let leftLecturerRoleOrDept = false;
    const targetPrev = baseStaff.find((s) => s.id === targetUserId);
    if (targetPrev) {
      leftLecturerRoleOrDept =
        nextRole !== 'lecturer' || resolvedDeptId !== targetPrev.department_id;
    }

    const nextClasses = leftLecturerRoleOrDept
      ? baseClasses.map((c) =>
          c.assigned_advisor_id === targetUserId
            ? { ...c, assigned_advisor_id: null, assigned_advisor_name: null }
            : c
        )
      : baseClasses;

    const fallbackDeptObj = displacedFallbackDeptId
      ? departments.find((d) => d.id === displacedFallbackDeptId) ?? null
      : null;

    const nextStaff: StaffMemberRecord[] = baseStaff.map((s) => {
      if (s.id === targetUserId) {
        const nextLevels = leftLecturerRoleOrDept ? [] : s.assigned_levels;
        const nextPos: StaffPositionFilter =
          nextRole === 'lecturer'
            ? nextLevels.length > 0
              ? 'level_advisor'
              : 'unassigned_lecturer'
            : nextRole;
        return {
          ...s,
          role: nextRole,
          advisor_position: nextPos,
          department_id: resolvedDeptId,
          department_name: deptObj?.name ?? null,
          faculty_id: resolvedFacId,
          faculty_name: facName,
          assigned_levels: nextLevels,
          assigned_class_label: buildAssignedClassLabel({
            role: nextRole,
            departmentName: deptObj?.name ?? null,
            facultyName: facName,
            assignedLevels: nextLevels,
          }),
        };
      }

      if (displacedHolderId && s.id === displacedHolderId) {
        const demotedDeptId =
          s.role === 'dean' ? displacedFallbackDeptId || null : s.department_id;
        const demotedDept = demotedDeptId
          ? departments.find((d) => d.id === demotedDeptId) ?? null
          : fallbackDeptObj;
        const demotedFacId = demotedDept?.faculty_id ?? s.faculty_id;
        const demotedFacName = demotedFacId
          ? faculties.find((f) => f.id === demotedFacId)?.name ?? null
          : null;

        return {
          ...s,
          role: 'lecturer',
          advisor_position: 'unassigned_lecturer',
          department_id: demotedDeptId,
          department_name: demotedDept?.name ?? null,
          faculty_id: demotedFacId,
          faculty_name: demotedFacName,
          assigned_levels: [],
          assigned_class_label: buildAssignedClassLabel({
            role: 'lecturer',
            departmentName: demotedDept?.name ?? null,
            facultyName: demotedFacName,
            assignedLevels: [],
          }),
        };
      }

      return s;
    });

    const nextStats = recomputeAdminStats(
      baseStats,
      nextStaff,
      faculties.length,
      departments.length,
      nextClasses
    );

    return { nextStaff, nextStats, nextClasses };
  }

  async function executeInlineSave(
    member: StaffMemberRecord,
    draft: { role: StaffRole; department_id: string; faculty_id: string },
    options?: {
      confirmedReplace?: boolean;
      fallbackDepartmentId?: string | null;
      displacedHolderId?: string | null;
    }
  ) {
    const snapshot = {
      stats,
      staff,
      classes,
      rowEdits,
    };

    const nextDeptId =
      draft.role === 'lecturer' || draft.role === 'hod'
        ? draft.department_id || null
        : null;
    const nextFacId = draft.role === 'admin' ? null : draft.faculty_id || null;

    // Optimistic UI update immediately
    const optimistic = buildOptimisticStaffStateAfterMutation({
      baseStaff: staff,
      baseStats: stats,
      baseClasses: classes,
      targetUserId: member.id,
      nextRole: draft.role,
      nextDepartmentId: nextDeptId,
      nextFacultyId: nextFacId,
      displacedHolderId: options?.displacedHolderId ?? null,
      displacedFallbackDeptId: options?.fallbackDepartmentId ?? null,
    });

    setStaff(optimistic.nextStaff);
    setStats(optimistic.nextStats);
    setClasses(optimistic.nextClasses);
    setRowEdits((prev) => {
      const next = { ...prev };
      delete next[member.id];
      return next;
    });
    setReassignDialog(null);
    setSavingId(member.id);
    setDirectoryStatus(null);

    try {
      const res = await fetch('/api/admin/staff', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          staffUserId: member.id,
          role: draft.role,
          facultyId: nextFacId,
          departmentId: nextDeptId,
          confirmedReplace: Boolean(options?.confirmedReplace),
          fallbackDepartmentId: options?.fallbackDepartmentId ?? null,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        code?: string;
        title?: string;
        currentHolder?: RoleHolderSummary;
        requiresFallbackDepartment?: boolean;
        displacedHolderName?: string | null;
        stats?: AdminStatsSummary;
        staff?: StaffMemberRecord[];
        classes?: DepartmentClassOption[];
      };

      if (!res.ok) {
        // Atomic rollback to pre-action snapshot
        setStats(snapshot.stats);
        setStaff(snapshot.staff);
        setClasses(snapshot.classes);
        setRowEdits(snapshot.rowEdits);

        if (data.code === 'ROLE_OCCUPIED' && data.currentHolder) {
          setReassignDialog({
            kind: 'inline_update',
            title: data.title || 'Reassign occupied role?',
            description: data.error || 'Another staff member currently holds this role.',
            currentHolder: data.currentHolder,
            newAssigneeName: member.full_name,
            newAssigneeStaffId: member.staff_id,
            newRole: draft.role,
            targetDepartmentId: nextDeptId,
            targetFacultyId: nextFacId,
            requiresFallbackDepartment: Boolean(data.requiresFallbackDepartment),
            fallbackDepartmentId: '',
            member,
            draft,
          });
          return;
        }

        setAlertDialog({
          title: data.title || 'Unable to update staff role',
          message: data.error || 'Unable to update staff assignment.',
          tone: data.code === 'SELF_ADMIN_LOCKED' ? 'danger' : 'warning',
        });
        return;
      }

      applyPayload(data);
      setDirectoryStatus({
        type: 'success',
        text: data.displacedHolderName
          ? `Updated ${member.full_name} to ${ROLE_LABELS[draft.role]}. ${data.displacedHolderName} was returned to Regular Lecturer.`
          : `Updated ${member.full_name} to ${ROLE_LABELS[draft.role]}.`,
      });
    } catch {
      setStats(snapshot.stats);
      setStaff(snapshot.staff);
      setClasses(snapshot.classes);
      setRowEdits(snapshot.rowEdits);
      setAlertDialog({
        title: 'Network error',
        message: 'Could not save the role update. Changes have been rolled back.',
        tone: 'danger',
      });
    } finally {
      setSavingId(null);
    }
  }

  function handleSaveAssignment(member: StaffMemberRecord) {
    if (savingId === member.id) return;

    const draft = rowEdits[member.id] ?? {
      role: member.role,
      department_id: member.department_id ?? '',
      faculty_id: member.faculty_id ?? faculties[0]?.id ?? '',
    };

    const nextDeptId =
      draft.role === 'lecturer' || draft.role === 'hod'
        ? draft.department_id || null
        : null;
    const deptObj = nextDeptId
      ? departments.find((d) => d.id === nextDeptId) ?? null
      : null;
    const nextFacId =
      draft.role === 'admin'
        ? null
        : deptObj?.faculty_id ?? (draft.faculty_id || null);

    const validation = validateSingleHolderRoleTransition({
      actorUserId,
      targetUserId: member.id,
      targetCurrentRole: member.role,
      targetCurrentDepartmentId: member.department_id,
      targetCurrentFacultyId: member.faculty_id,
      targetFullName: member.full_name,
      nextRole: draft.role,
      nextDepartmentId: nextDeptId,
      nextFacultyId: nextFacId,
      existingStaff: roleHolders,
      validDepartmentIds: new Set(departments.map((d) => d.id)),
    });

    if (!validation.ok) {
      if (validation.code === 'ROLE_OCCUPIED' && validation.currentHolder) {
        const holderDeptOrFac =
          draft.role === 'hod'
            ? deptObj?.name || validation.currentHolder.department_name || 'this department'
            : faculties.find((f) => f.id === nextFacId)?.name ||
              validation.currentHolder.faculty_name ||
              'this faculty';
        setReassignDialog({
          kind: 'inline_update',
          title:
            draft.role === 'hod'
              ? 'Reassign Head of Department?'
              : 'Reassign Faculty Dean?',
          description: `Another staff member currently leads ${holderDeptOrFac}.`,
          currentHolder: validation.currentHolder,
          newAssigneeName: member.full_name,
          newAssigneeStaffId: member.staff_id,
          newRole: draft.role,
          targetDepartmentId: nextDeptId,
          targetFacultyId: nextFacId,
          requiresFallbackDepartment: Boolean(validation.requiresFallbackDepartment),
          fallbackDepartmentId: '',
          consequenceNote:
            member.assigned_levels.length > 0
              ? `Continuing will remove ${validation.currentHolder.full_name}'s leadership role (returning them to Regular Lecturer) and end ${member.full_name}'s active ${member.assigned_levels.map((l) => `${l}L`).join(', ')} cohort advising assignment.`
              : `Continuing will remove ${validation.currentHolder.full_name}'s leadership role and return them to Regular Lecturer unless reversed later.`,
          member,
          draft,
        });
        return;
      }

      setAlertDialog({
        title: validation.title,
        message: validation.message,
        tone: validation.code === 'SELF_ADMIN_LOCKED' ? 'danger' : 'warning',
      });
      return;
    }

    void executeInlineSave(member, draft);
  }

  async function executeCreateStaff(options?: {
    confirmedReplace?: boolean;
    fallbackDepartmentId?: string | null;
    displacedHolderId?: string | null;
  }) {
    if (creating) return;

    const trimmedName = fullName.trim();
    const trimmedEmail = email.trim().toLowerCase();
    const upperStaffId = staffId.trim().toUpperCase();
    const targetDeptId =
      role === 'lecturer' || role === 'hod' ? departmentId || null : null;
    const deptObj = targetDeptId
      ? departments.find((d) => d.id === targetDeptId) ?? null
      : null;
    const targetFacId =
      role === 'admin' ? null : deptObj?.faculty_id ?? (facultyId || null);
    const facName = targetFacId
      ? faculties.find((f) => f.id === targetFacId)?.name ?? null
      : null;
    const levelNum =
      role === 'lecturer' && initialLevel
        ? Number.parseInt(initialLevel, 10)
        : null;

    const snapshot = {
      stats,
      staff,
      classes,
      provisionOpen,
      form: {
        fullName,
        email,
        staffId,
        password,
        role,
        facultyId,
        departmentId,
        initialLevel,
        advancedCreateOpen,
      },
    };

    const tempId = `optimistic-${Date.now()}`;
    const optimisticRecord: StaffMemberRecord = {
      id: tempId,
      full_name: trimmedName,
      email: trimmedEmail,
      staff_id: upperStaffId,
      role,
      advisor_position:
        role === 'lecturer'
          ? levelNum
            ? 'level_advisor'
            : 'unassigned_lecturer'
          : role,
      department_id: targetDeptId,
      department_name: deptObj?.name ?? null,
      faculty_id: targetFacId,
      faculty_name: facName,
      assigned_levels: levelNum ? [levelNum] : [],
      assigned_class_label: buildAssignedClassLabel({
        role,
        departmentName: deptObj?.name ?? null,
        facultyName: facName,
        assignedLevels: levelNum ? [levelNum] : [],
      }),
      created_at: new Date().toISOString(),
    };

    const fallbackDeptObj = options?.fallbackDepartmentId
      ? departments.find((d) => d.id === options.fallbackDepartmentId) ?? null
      : null;

    const nextStaff = [
      optimisticRecord,
      ...staff.map((s) => {
        if (options?.displacedHolderId && s.id === options.displacedHolderId) {
          const demotedDeptId =
            s.role === 'dean' ? options.fallbackDepartmentId || null : s.department_id;
          const demotedDept = demotedDeptId
            ? departments.find((d) => d.id === demotedDeptId) ?? null
            : fallbackDeptObj;
          const demotedFacId = demotedDept?.faculty_id ?? s.faculty_id;
          const demotedFacName = demotedFacId
            ? faculties.find((f) => f.id === demotedFacId)?.name ?? null
            : null;
          return {
            ...s,
            role: 'lecturer' as const,
            advisor_position: 'unassigned_lecturer' as const,
            department_id: demotedDeptId,
            department_name: demotedDept?.name ?? null,
            faculty_id: demotedFacId,
            faculty_name: demotedFacName,
            assigned_levels: [],
            assigned_class_label: buildAssignedClassLabel({
              role: 'lecturer',
              departmentName: demotedDept?.name ?? null,
              facultyName: demotedFacName,
              assignedLevels: [],
            }),
          };
        }
        return s;
      }),
    ];

    const nextClasses =
      role === 'lecturer' && targetDeptId && levelNum
        ? classes.map((c) =>
            c.department_id === targetDeptId && c.level === levelNum
              ? { ...c, assigned_advisor_id: tempId, assigned_advisor_name: trimmedName }
              : c
          )
        : classes;

    const nextStats = recomputeAdminStats(
      stats,
      nextStaff,
      faculties.length,
      departments.length,
      nextClasses
    );

    // Optimistically apply changes and close modals
    setStaff(nextStaff);
    setClasses(nextClasses);
    setStats(nextStats);
    setReassignDialog(null);
    setProvisionOpen(false);
    setDirectoryStatus(null);
    setCreating(true);

    try {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: trimmedName,
          email: trimmedEmail,
          staffId: upperStaffId,
          password,
          role,
          facultyId: targetFacId,
          departmentId: targetDeptId,
          initialLevel: levelNum ? String(levelNum) : null,
          confirmedReplace: Boolean(options?.confirmedReplace),
          fallbackDepartmentId: options?.fallbackDepartmentId ?? null,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        code?: string;
        title?: string;
        currentHolder?: RoleHolderSummary;
        requiresFallbackDepartment?: boolean;
        displacedHolderName?: string | null;
        stats?: AdminStatsSummary;
        staff?: StaffMemberRecord[];
        faculties?: FacultyOption[];
        departments?: DepartmentOption[];
        classes?: DepartmentClassOption[];
      };

      if (!res.ok) {
        // Atomic rollback
        setStats(snapshot.stats);
        setStaff(snapshot.staff);
        setClasses(snapshot.classes);
        setProvisionOpen(true);

        if (data.code === 'ROLE_OCCUPIED' && data.currentHolder) {
          setReassignDialog({
            kind: 'create_staff',
            title: data.title || 'Reassign occupied role?',
            description: data.error || 'Another staff member currently holds this role.',
            currentHolder: data.currentHolder,
            newAssigneeName: trimmedName,
            newAssigneeStaffId: upperStaffId,
            newRole: role,
            targetDepartmentId: targetDeptId,
            targetFacultyId: targetFacId,
            requiresFallbackDepartment: Boolean(data.requiresFallbackDepartment),
            fallbackDepartmentId: '',
          });
          return;
        }

        setAlertDialog({
          title: data.title || 'Unable to provision staff account',
          message: data.error || 'Could not create and assign staff account.',
          tone: data.code === 'SELF_ADMIN_LOCKED' ? 'danger' : 'warning',
        });
        return;
      }

      applyPayload(data);
      resetCreateFormFields();
      setDirectoryStatus({
        type: 'success',
        text: `Provisioned ${trimmedName} (${upperStaffId}) as ${ROLE_LABELS[role]}${
          levelNum ? ` · ${levelNum}L Level Advisor` : ''
        }${
          data.displacedHolderName
            ? `. ${data.displacedHolderName} was returned to Regular Lecturer.`
            : '.'
        }`,
      });
    } catch {
      setStats(snapshot.stats);
      setStaff(snapshot.staff);
      setClasses(snapshot.classes);
      setProvisionOpen(true);
      setAlertDialog({
        title: 'Network error',
        message: 'Could not provision the staff account. Changes were rolled back.',
        tone: 'danger',
      });
    } finally {
      setCreating(false);
    }
  }

  function handleCreateStaff(e: React.FormEvent) {
    e.preventDefault();
    if (creating) return;

    const trimmedName = fullName.trim();
    const upperStaffId = staffId.trim().toUpperCase();

    if (trimmedName.length < 2) {
      setAlertDialog({
        title: 'Full name required',
        message: 'Enter the staff member full name (at least 2 characters).',
      });
      return;
    }

    if (staff.some((s) => s.staff_id.toUpperCase() === upperStaffId)) {
      setAlertDialog({
        title: 'Already assigned',
        message: `Staff ID ${upperStaffId} is already assigned to another staff account.`,
      });
      return;
    }

    const targetDeptId =
      role === 'lecturer' || role === 'hod' ? departmentId || null : null;
    const deptObj = targetDeptId
      ? departments.find((d) => d.id === targetDeptId) ?? null
      : null;
    const targetFacId =
      role === 'admin' ? null : deptObj?.faculty_id ?? (facultyId || null);

    const roleCheck = validateSingleHolderRoleTransition({
      actorUserId,
      targetUserId: null,
      nextRole: role,
      nextDepartmentId: targetDeptId,
      nextFacultyId: targetFacId,
      existingStaff: roleHolders,
      validDepartmentIds: new Set(departments.map((d) => d.id)),
    });

    if (!roleCheck.ok) {
      if (roleCheck.code === 'ROLE_OCCUPIED' && roleCheck.currentHolder) {
        setReassignDialog({
          kind: 'create_staff',
          title:
            role === 'hod'
              ? 'Reassign Head of Department?'
              : 'Reassign Faculty Dean?',
          description: `Creating ${trimmedName} as ${ROLE_LABELS[role]} will replace the current holder.`,
          currentHolder: roleCheck.currentHolder,
          newAssigneeName: trimmedName,
          newAssigneeStaffId: upperStaffId,
          newRole: role,
          targetDepartmentId: targetDeptId,
          targetFacultyId: targetFacId,
          requiresFallbackDepartment: Boolean(roleCheck.requiresFallbackDepartment),
          fallbackDepartmentId: '',
        });
        return;
      }

      setAlertDialog({
        title: roleCheck.title,
        message: roleCheck.message,
        tone: roleCheck.code === 'SELF_ADMIN_LOCKED' ? 'danger' : 'warning',
      });
      return;
    }

    if (role === 'lecturer' && initialLevel) {
      const levelNum = Number.parseInt(initialLevel, 10);
      const levelCheck = validateInitialLevelCohortSlot({
        departmentId: targetDeptId,
        departmentName: deptObj?.name ?? null,
        level: levelNum,
        existingClasses: classes,
      });

      if (!levelCheck.ok) {
        setAlertDialog({
          title: levelCheck.title,
          message: levelCheck.message,
          tone: 'warning',
        });
        return;
      }
    }

    void executeCreateStaff();
  }

  async function handleHierarchyCreate(
    entity: 'faculty' | 'department' | 'class',
    e: React.FormEvent
  ) {
    e.preventDefault();
    if (hierarchyBusy) return;

    const snapshot = { stats, faculties, departments, classes };
    setHierarchyBusy(true);
    setHierarchyStatus(null);

    // Optimistic preview
    if (entity === 'faculty' && newFacultyName.trim()) {
      const nextFacs = [
        ...faculties,
        { id: `opt-fac-${Date.now()}`, name: newFacultyName.trim() },
      ];
      setFaculties(nextFacs);
      setStats((prev) => ({ ...prev, faculties: nextFacs.length }));
    }

    try {
      const payload =
        entity === 'faculty'
          ? { entity, name: newFacultyName }
          : entity === 'department'
            ? {
                entity,
                name: newDeptName,
                code: newDeptCode,
                facultyId: newDeptFacultyId,
              }
            : { entity, departmentId: newClassDeptId, level: newClassLevel };

      const res = await fetch('/api/admin/hierarchy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        error?: string;
        stats?: AdminStatsSummary;
        staff?: StaffMemberRecord[];
        faculties?: FacultyOption[];
        departments?: DepartmentOption[];
        classes?: DepartmentClassOption[];
      };
      if (!res.ok) {
        setStats(snapshot.stats);
        setFaculties(snapshot.faculties);
        setDepartments(snapshot.departments);
        setClasses(snapshot.classes);
        setAlertDialog({
          title: 'Could not update hierarchy',
          message: data.error || 'Could not update organizational hierarchy.',
          tone: 'warning',
        });
        return;
      }

      applyPayload(data);
      if (entity === 'faculty') {
        setHierarchyStatus({
          type: 'success',
          text: `Added faculty "${newFacultyName.trim()}".`,
        });
        setNewFacultyName('');
      } else if (entity === 'department') {
        setHierarchyStatus({
          type: 'success',
          text: `Added department "${newDeptName.trim()}" (${newDeptCode.trim().toUpperCase()}) with 100L–400L cohorts.`,
        });
        setNewDeptName('');
        setNewDeptCode('');
      } else {
        setHierarchyStatus({
          type: 'success',
          text: `Activated ${newClassLevel}L class cohort.`,
        });
      }
    } catch {
      setStats(snapshot.stats);
      setFaculties(snapshot.faculties);
      setDepartments(snapshot.departments);
      setClasses(snapshot.classes);
      setAlertDialog({
        title: 'Network error',
        message: 'Could not reach the server. Hierarchy changes were rolled back.',
        tone: 'danger',
      });
    } finally {
      setHierarchyBusy(false);
    }
  }

  async function handleToggleClass(cls: DepartmentClassOption) {
    if (hierarchyBusy) return;
    const snapshot = { stats, classes };

    const nextClasses = classes.map((c) =>
      c.id === cls.id ? { ...c, is_active: !c.is_active } : c
    );
    setClasses(nextClasses);
    setStats((prev) => ({
      ...prev,
      classes: nextClasses.filter((c) => c.is_active).length,
    }));
    setHierarchyBusy(true);
    setHierarchyStatus(null);

    try {
      const res = await fetch('/api/admin/hierarchy', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entity: 'class',
          id: cls.id,
          isActive: !cls.is_active,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        stats?: AdminStatsSummary;
        classes?: DepartmentClassOption[];
      };
      if (!res.ok) {
        setStats(snapshot.stats);
        setClasses(snapshot.classes);
        setAlertDialog({
          title: 'Could not update class cohort',
          message: data.error || 'Unable to toggle class status.',
          tone: 'warning',
        });
        return;
      }
      applyPayload(data);
    } catch {
      setStats(snapshot.stats);
      setClasses(snapshot.classes);
      setAlertDialog({
        title: 'Network error',
        message: 'Unable to toggle class status. Changes were rolled back.',
        tone: 'danger',
      });
    } finally {
      setHierarchyBusy(false);
    }
  }

  function handleConfirmReassign() {
    if (!reassignDialog) return;
    if (reassignDialog.kind === 'inline_update' && reassignDialog.member && reassignDialog.draft) {
      void executeInlineSave(reassignDialog.member, reassignDialog.draft, {
        confirmedReplace: true,
        fallbackDepartmentId: reassignDialog.requiresFallbackDepartment
          ? reassignDialog.fallbackDepartmentId
          : null,
        displacedHolderId: reassignDialog.currentHolder.id,
      });
      return;
    }

    if (reassignDialog.kind === 'create_staff') {
      void executeCreateStaff({
        confirmedReplace: true,
        fallbackDepartmentId: reassignDialog.requiresFallbackDepartment
          ? reassignDialog.fallbackDepartmentId
          : null,
        displacedHolderId: reassignDialog.currentHolder.id,
      });
    }
  }

  const hasActiveDirectoryFilters =
    search.trim().length > 0 || roleFilter !== 'all' || deptFilter !== 'all';

  return (
    <div className="admin-console-stack">
      {/* Top 5 Summary Cards */}
      <section className="admin-kpi-grid" aria-label="Portal role summary counts">
        <article className="card metric-card">
          <div className="metric-top">
            <span className="metric-label">Students</span>
            <span className="metric-icon">
              <Icon name="graduation" size={17} />
            </span>
          </div>
          <strong className="metric-value mono tabular-nums">{stats.students}</strong>
          <span className="metric-note">Enrolled student accounts</span>
        </article>

        <article className="card metric-card">
          <div className="metric-top">
            <span className="metric-label">Total Staff</span>
            <span className="metric-icon">
              <Icon name="users" size={17} />
            </span>
          </div>
          <strong className="metric-value mono tabular-nums">{stats.staff}</strong>
          <span className="metric-note tabular-nums">
            {stats.unassigned_lecturers} unassigned lecturer
            {stats.unassigned_lecturers === 1 ? '' : 's'}
          </span>
        </article>

        <article className="card metric-card">
          <div className="metric-top">
            <span className="metric-label">Deans</span>
            <span className="metric-icon">
              <Icon name="building" size={17} />
            </span>
          </div>
          <strong className="metric-value mono tabular-nums">{stats.deans}</strong>
          <span className="metric-note tabular-nums">
            Max 1 per faculty · {stats.faculties} active
          </span>
        </article>

        <article className="card metric-card">
          <div className="metric-top">
            <span className="metric-label">Level Advisors</span>
            <span className="metric-icon">
              <Icon name="award" size={17} />
            </span>
          </div>
          <strong className="metric-value mono tabular-nums">{stats.level_advisors}</strong>
          <span className="metric-note tabular-nums">
            {stats.classes} configured cohorts
          </span>
        </article>

        <article className="card metric-card">
          <div className="metric-top">
            <span className="metric-label">HODs</span>
            <span className="metric-icon">
              <Icon name="shield" size={17} />
            </span>
          </div>
          <strong className="metric-value mono tabular-nums">{stats.hods}</strong>
          <span className="metric-note tabular-nums">
            Max 1 per dept · {stats.departments} depts
          </span>
        </article>
      </section>

      {/* Admin Quick Action Bar */}
      <section className="card panel admin-action-bar" aria-label="Administration actions">
        <div className="admin-action-copy">
          <strong>Organization &amp; user provisioning</strong>
          <span className="dash-sem-meta tabular-nums">
            {stats.faculties} faculties · {stats.departments} departments · {stats.classes}{' '}
            class cohorts (100L–400L) · Single-holder governance active
          </span>
        </div>

        <div className="admin-action-buttons">
          <button
            type="button"
            className="primary-button"
            onClick={() => {
              resetCreateFormFields();
              setProvisionOpen(true);
            }}
          >
            <Icon name="plus" size={15} />
            <span>Provision user</span>
          </button>

          <button
            type="button"
            className={hierarchyOpen ? 'secondary-button' : 'ghost-button'}
            onClick={() => {
              setHierarchyOpen((prev) => !prev);
              setHierarchyStatus(null);
            }}
          >
            <Icon name="layers" size={15} />
            <span>{hierarchyOpen ? 'Hide hierarchy' : 'Org hierarchy'}</span>
          </button>

          {mode === 'dashboard' ? (
            <Link href="/dashboard/staff" className="ghost-button">
              <Icon name="users" size={15} />
              <span>View all staff</span>
            </Link>
          ) : (
            <Link href="/dashboard/profile#admin-resets-heading" className="ghost-button">
              <Icon name="lock" size={15} />
              <span>Password resets</span>
            </Link>
          )}
        </div>
      </section>

      {/* Organizational Hierarchy Configuration Panel */}
      {hierarchyOpen ? (
        <section className="card panel" aria-labelledby="org-hierarchy-heading">
          <div className="panel-header">
            <div className="panel-title-wrap">
              <div className="panel-icon">
                <Icon name="building" size={18} />
              </div>
              <div>
                <h2 className="panel-title" id="org-hierarchy-heading">
                  Organizational hierarchy (Faculties, Departments &amp; Classes)
                </h2>
                <p className="panel-copy">
                  Configure faculties, departments, and 100L–400L class cohorts across
                  the university.
                </p>
              </div>
            </div>

            <div className="dm-tabs tabular-nums" role="tablist" aria-label="Hierarchy entities">
              <button
                type="button"
                role="tab"
                aria-selected={hierarchyTab === 'faculties'}
                className={hierarchyTab === 'faculties' ? 'active' : ''}
                onClick={() => setHierarchyTab('faculties')}
              >
                Faculties ({faculties.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={hierarchyTab === 'departments'}
                className={hierarchyTab === 'departments' ? 'active' : ''}
                onClick={() => setHierarchyTab('departments')}
              >
                Departments ({departments.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={hierarchyTab === 'classes'}
                className={hierarchyTab === 'classes' ? 'active' : ''}
                onClick={() => setHierarchyTab('classes')}
              >
                Classes ({classes.length})
              </button>
            </div>
          </div>

          {hierarchyStatus ? (
            <div
              className={`notice ${hierarchyStatus.type === 'error' ? 'error' : ''}`}
              role={hierarchyStatus.type === 'error' ? 'alert' : 'status'}
              style={{ marginBottom: 14, marginTop: 0 }}
            >
              <Icon
                name={hierarchyStatus.type === 'error' ? 'alert' : 'checkCircle'}
                size={16}
              />
              <span>{hierarchyStatus.text}</span>
            </div>
          ) : null}

          {hierarchyTab === 'faculties' ? (
            <div className="hierarchy-section">
              <form
                className="hierarchy-inline-form"
                onSubmit={(e) => handleHierarchyCreate('faculty', e)}
              >
                <input
                  type="text"
                  required
                  minLength={3}
                  value={newFacultyName}
                  onChange={(e) => setNewFacultyName(e.target.value)}
                  placeholder="New faculty name (e.g. Faculty of Engineering)"
                  aria-label="New faculty name"
                />
                <button
                  type="submit"
                  className="primary-button"
                  disabled={hierarchyBusy}
                >
                  <Icon name="plus" size={15} />
                  <span>Add faculty</span>
                </button>
              </form>

              <div className="results-table-wrap">
                <table className="results-table dash-compact-table">
                  <thead>
                    <tr>
                      <th>Faculty Name</th>
                      <th className="num-col">Departments</th>
                    </tr>
                  </thead>
                  <tbody>
                    {faculties.map((f) => {
                      const deptCount = departments.filter(
                        (d) => d.faculty_id === f.id
                      ).length;
                      return (
                        <tr key={f.id}>
                          <td>
                            <strong>{f.name}</strong>
                          </td>
                          <td className="mono num-col tabular-nums">{deptCount}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          {hierarchyTab === 'departments' ? (
            <div className="hierarchy-section">
              <form
                className="hierarchy-inline-form"
                onSubmit={(e) => handleHierarchyCreate('department', e)}
              >
                <select
                  value={newDeptFacultyId}
                  onChange={(e) => setNewDeptFacultyId(e.target.value)}
                  aria-label="Faculty for new department"
                  required
                >
                  {faculties.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={newDeptName}
                  onChange={(e) => setNewDeptName(e.target.value)}
                  placeholder="Department name (e.g. Artificial Intelligence)"
                  aria-label="Department name"
                />
                <input
                  type="text"
                  required
                  maxLength={8}
                  className="mono"
                  value={newDeptCode}
                  onChange={(e) => setNewDeptCode(e.target.value.toUpperCase())}
                  placeholder="Code (AI)"
                  aria-label="Department code"
                  style={{ maxWidth: 110 }}
                />
                <button
                  type="submit"
                  className="primary-button"
                  disabled={hierarchyBusy}
                >
                  <Icon name="plus" size={15} />
                  <span>Add dept</span>
                </button>
              </form>

              <div className="results-table-wrap">
                <table className="results-table dash-compact-table">
                  <thead>
                    <tr>
                      <th>Code</th>
                      <th>Department</th>
                      <th>Faculty</th>
                      <th className="num-col">Active Classes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {departments.map((d) => {
                      const facName =
                        faculties.find((f) => f.id === d.faculty_id)?.name ?? 'Faculty';
                      const clsCount = classes.filter(
                        (c) => c.department_id === d.id && c.is_active
                      ).length;
                      return (
                        <tr key={d.id}>
                          <td className="mono tabular-nums">
                            <strong>{d.code}</strong>
                          </td>
                          <td>{d.name}</td>
                          <td style={{ color: 'var(--muted)' }}>{facName}</td>
                          <td className="mono num-col tabular-nums">{clsCount}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          {hierarchyTab === 'classes' ? (
            <div className="hierarchy-section">
              <form
                className="hierarchy-inline-form"
                onSubmit={(e) => handleHierarchyCreate('class', e)}
              >
                <select
                  value={newClassDeptId}
                  onChange={(e) => setNewClassDeptId(e.target.value)}
                  aria-label="Department for class cohort"
                  required
                >
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.code})
                    </option>
                  ))}
                </select>
                <select
                  value={newClassLevel}
                  onChange={(e) => setNewClassLevel(e.target.value)}
                  aria-label="Class level"
                >
                  {[100, 200, 300, 400].map((lvl) => (
                    <option key={lvl} value={String(lvl)}>
                      {lvl} Level
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  className="primary-button"
                  disabled={hierarchyBusy}
                >
                  <Icon name="plus" size={15} />
                  <span>Add / enable class</span>
                </button>
              </form>

              <div className="results-table-wrap">
                <table className="results-table dash-compact-table">
                  <thead>
                    <tr>
                      <th>Department</th>
                      <th>Class Level</th>
                      <th>Assigned Level Advisor</th>
                      <th className="num-col">Students</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {classes.map((cls) => (
                      <tr key={cls.id}>
                        <td>
                          <strong>{cls.department_name}</strong>{' '}
                          <span className="mono" style={{ color: 'var(--muted)' }}>
                            ({cls.department_code})
                          </span>
                        </td>
                        <td className="mono tabular-nums">{cls.level}L</td>
                        <td>
                          {cls.assigned_advisor_name ? (
                            cls.assigned_advisor_name
                          ) : (
                            <span style={{ color: 'var(--warning)' }}>Unassigned</span>
                          )}
                        </td>
                        <td className="mono num-col tabular-nums">{cls.student_count}</td>
                        <td>
                          <span
                            className={`status-pill ${
                              cls.is_active ? 'is-passed' : 'is-carryover'
                            }`}
                          >
                            {cls.is_active ? 'Active' : 'Inactive'}
                          </span>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="ghost-button"
                            disabled={hierarchyBusy}
                            onClick={() => handleToggleClass(cls)}
                          >
                            {cls.is_active ? 'Disable' : 'Enable'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Filterable Staff & User Management Table */}
      <section className="card panel" aria-labelledby="staff-directory-heading">
        <div className="panel-header">
          <div className="panel-title-wrap">
            <div className="panel-icon">
              <Icon name="users" size={19} />
            </div>
            <div>
              <h2 className="panel-title" id="staff-directory-heading">
                Staff &amp; user management
              </h2>
              <p className="panel-copy">
                Single-holder leadership rules: max 1 HOD per department, 1 Dean per
                faculty, and 1 Portal Admin.
              </p>
            </div>
          </div>

          <div className="staff-filter-bar">
            <div className="dm-search-wrap" style={{ minWidth: 210 }}>
              <span className="dm-search-icon">
                <Icon name="search" size={15} />
              </span>
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, staff ID, class…"
                aria-label="Search staff directory"
              />
            </div>

            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              aria-label="Filter staff by role or position"
              className="tabular-nums"
              style={{ minHeight: 38, padding: '6px 10px' }}
            >
              <option value="all">All roles ({staff.length})</option>
              <option value="level_advisor">
                Level Advisors ({stats.level_advisors})
              </option>
              <option value="unassigned_lecturer">
                Unassigned Lecturers ({stats.unassigned_lecturers})
              </option>
              <option value="hod">HODs ({stats.hods})</option>
              <option value="dean">Deans ({stats.deans})</option>
              <option value="admin">Admins ({stats.admins})</option>
            </select>

            <select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              aria-label="Filter staff by department"
              style={{ minHeight: 38, padding: '6px 10px' }}
            >
              <option value="all">All departments</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {directoryStatus ? (
          <div
            className={`notice ${directoryStatus.type === 'error' ? 'error' : ''}`}
            role={directoryStatus.type === 'error' ? 'alert' : 'status'}
            style={{ marginBottom: 14, marginTop: 0 }}
          >
            <Icon
              name={directoryStatus.type === 'error' ? 'alert' : 'checkCircle'}
              size={16}
            />
            <span>{directoryStatus.text}</span>
          </div>
        ) : null}

        {filteredStaff.length === 0 ? (
          <div className="empty-state">
            <Icon name="users" size={24} />
            <h3 className="empty-state-title">
              {staff.length === 0
                ? 'No staff accounts provisioned yet'
                : 'No staff accounts match your active filters'}
            </h3>
            <p className="empty-state-copy">
              {staff.length === 0
                ? 'Deans, Heads of Department, Lecturers, and Level Advisors will appear here once provisioned, with single-holder leadership checks and cohort placement controls.'
                : 'Your search or role/department filter returned zero accounts. Reset filters to inspect all staff placements.'}
            </p>
            <div className="empty-state-action">
              {staff.length === 0 || !hasActiveDirectoryFilters ? (
                <button
                  type="button"
                  className="primary-button"
                  onClick={() => {
                    resetCreateFormFields();
                    setProvisionOpen(true);
                  }}
                >
                  <Icon name="plus" size={15} />
                  <span>Provision first staff member</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => {
                    setSearch('');
                    setRoleFilter('all');
                    setDeptFilter('all');
                  }}
                >
                  Reset filters
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="results-table-wrap">
            <table className="results-table">
              <thead>
                <tr>
                  <th>Staff ID</th>
                  <th>Name &amp; Email</th>
                  <th>Position / Role</th>
                  <th>Assigned Dept / Class</th>
                  <th>Update Placement</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredStaff.map((member) => {
                  const draft = rowEdits[member.id] ?? {
                    role: member.role,
                    department_id: member.department_id ?? '',
                    faculty_id: member.faculty_id ?? faculties[0]?.id ?? '',
                  };
                  const isDirty = Boolean(rowEdits[member.id]);
                  const needsDept =
                    draft.role === 'lecturer' || draft.role === 'hod';

                  return (
                    <tr key={member.id}>
                      <td className="mono tabular-nums">
                        <strong>{member.staff_id || '—'}</strong>
                      </td>
                      <td>
                        <div>
                          <strong>{member.full_name}</strong>
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                          {member.email}
                        </div>
                      </td>
                      <td>
                        <div style={{ display: 'grid', gap: 4 }}>
                          <span
                            className={`status-pill ${
                              member.advisor_position === 'unassigned_lecturer'
                                ? 'is-carryover'
                                : 'is-passed'
                            }`}
                            style={{ width: 'max-content' }}
                          >
                            {POSITION_LABELS[member.advisor_position]}
                          </span>
                          <select
                            className="table-input"
                            aria-label={`Role for ${member.full_name}`}
                            value={draft.role}
                            onChange={(e) => {
                              const nextRole = e.target.value as StaffRole;
                              const nextDept =
                                nextRole === 'lecturer' || nextRole === 'hod'
                                  ? draft.department_id ||
                                    member.department_id ||
                                    departments[0]?.id ||
                                    ''
                                  : '';
                              const deptObj = departments.find((d) => d.id === nextDept);
                              setRowEdits((prev) => ({
                                ...prev,
                                [member.id]: {
                                  role: nextRole,
                                  department_id: nextDept,
                                  faculty_id:
                                    nextRole === 'admin'
                                      ? ''
                                      : deptObj?.faculty_id ??
                                        draft.faculty_id ??
                                        faculties[0]?.id ??
                                        '',
                                },
                              }));
                            }}
                          >
                            <option value="lecturer">Lecturer / Advisor</option>
                            <option value="hod">HOD</option>
                            <option value="dean">Dean</option>
                            <option value="admin">Admin</option>
                          </select>
                        </div>
                      </td>
                      <td className="mono tabular-nums" style={{ fontSize: 12.5 }}>
                        {member.assigned_class_label}
                      </td>
                      <td>
                        {needsDept ? (
                          <select
                            className="table-input"
                            aria-label={`Department for ${member.full_name}`}
                            value={draft.department_id}
                            onChange={(e) => {
                              const nextDept = e.target.value;
                              const deptObj = departments.find(
                                (d) => d.id === nextDept
                              );
                              setRowEdits((prev) => ({
                                ...prev,
                                [member.id]: {
                                  ...draft,
                                  department_id: nextDept,
                                  faculty_id:
                                    deptObj?.faculty_id ?? draft.faculty_id,
                                },
                              }));
                            }}
                          >
                            <option value="">Select department…</option>
                            {departments.map((d) => (
                              <option key={d.id} value={d.id}>
                                {d.name}
                              </option>
                            ))}
                          </select>
                        ) : draft.role === 'dean' ? (
                          <select
                            className="table-input"
                            aria-label={`Faculty for ${member.full_name}`}
                            value={draft.faculty_id}
                            onChange={(e) =>
                              setRowEdits((prev) => ({
                                ...prev,
                                [member.id]: {
                                  ...draft,
                                  faculty_id: e.target.value,
                                },
                              }))
                            }
                          >
                            {faculties.map((f) => (
                              <option key={f.id} value={f.id}>
                                {f.name}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span style={{ color: 'var(--muted)', fontSize: 12.5 }}>
                            University-wide
                          </span>
                        )}
                      </td>
                      <td>
                        <button
                          type="button"
                          className={isDirty ? 'primary-button' : 'secondary-button'}
                          disabled={savingId === member.id}
                          onClick={() => handleSaveAssignment(member)}
                        >
                          {savingId === member.id ? 'Saving…' : 'Save'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Provision User Account Modal (Progressive Disclosure + Proximity Grouping) */}
      {provisionOpen ? (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="provision-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !creating) {
              setProvisionOpen(false);
            }
          }}
        >
          <div className="card modal-card">
            <div className="modal-header">
              <div>
                <h2 className="panel-title" id="provision-modal-title">
                  Provision staff account
                </h2>
                <p className="panel-copy">
                  Add essential details now — new staff default to Regular Lecturer for
                  the HOD or Dean to assign later.
                </p>
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label="Close modal"
                disabled={creating}
                onClick={() => setProvisionOpen(false)}
              >
                <Icon name="x" size={18} />
              </button>
            </div>

            <form className="form-group-stack" onSubmit={handleCreateStaff}>
              {/* Proximity Group 1: Staff Identity */}
              <div className="form-group-block">
                <h3 className="form-group-title">1. Staff Identity</h3>
                <div className="form-grid-2">
                  <div className="field">
                    <label htmlFor="modal-staff-name">Full name</label>
                    <input
                      id="modal-staff-name"
                      type="text"
                      required
                      minLength={2}
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="e.g. Dr. Folake Adeola"
                    />
                  </div>

                  <div className="field">
                    <label htmlFor="modal-staff-id">Staff ID</label>
                    <input
                      id="modal-staff-id"
                      type="text"
                      required
                      minLength={3}
                      className="mono tabular-nums"
                      value={staffId}
                      onChange={(e) => setStaffId(e.target.value.toUpperCase())}
                      placeholder="LASU/CSC/018"
                    />
                  </div>
                </div>
              </div>

              {/* Proximity Group 2: Access & Home Department */}
              <div className="form-group-block">
                <h3 className="form-group-title">2. Credentials &amp; Department</h3>
                <div className="form-grid-2">
                  <div className="field">
                    <label htmlFor="modal-staff-email">Institutional email</label>
                    <input
                      id="modal-staff-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="f.adeola@lasu.edu.ng"
                    />
                  </div>

                  <div className="field">
                    <label htmlFor="modal-staff-password">Initial password</label>
                    <input
                      id="modal-staff-password"
                      type="password"
                      required
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Minimum 8 characters"
                      autoComplete="new-password"
                    />
                  </div>
                </div>

                {role === 'lecturer' || role === 'hod' ? (
                  <div className="field">
                    <div className="field-header">
                      <label htmlFor="modal-staff-dept">Department</label>
                      <span className="field-hint">
                        {role === 'hod' && currentHodForCreateDept
                          ? `Current HOD: ${currentHodForCreateDept.full_name}`
                          : 'Required for lecturer & HOD scoping'}
                      </span>
                    </div>
                    <select
                      id="modal-staff-dept"
                      value={departmentId}
                      onChange={(e) => {
                        const nextDept = e.target.value;
                        setDepartmentId(nextDept);
                        const deptObj = departments.find((d) => d.id === nextDept);
                        if (deptObj) setFacultyId(deptObj.faculty_id);
                      }}
                      required
                    >
                      {filteredCreateDepartments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name} ({d.code})
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}
              </div>

              {/* Progressive Disclosure: Optional Role Elevation & Initial Cohort */}
              <div className="disclosure-section">
                <button
                  type="button"
                  className="disclosure-toggle"
                  aria-expanded={advancedCreateOpen}
                  aria-controls="staff-advanced-placement"
                  onClick={() => setAdvancedCreateOpen((prev) => !prev)}
                >
                  <div className="disclosure-summary">
                    <strong>Role &amp; cohort placement options (Optional)</strong>
                    <span>{createRolePlacementSummary}</span>
                  </div>
                  <span
                    className={`disclosure-chevron ${
                      advancedCreateOpen ? 'is-open' : ''
                    }`}
                  >
                    <Icon name="chevron" size={16} />
                  </span>
                </button>

                {advancedCreateOpen ? (
                  <div className="disclosure-body" id="staff-advanced-placement">
                    <div className="form-grid-2">
                      <div className="field">
                        <label htmlFor="modal-staff-role">Role</label>
                        <select
                          id="modal-staff-role"
                          value={role}
                          onChange={(e) => {
                            const nextRole = e.target.value as StaffRole;
                            setRole(nextRole);
                            if (nextRole !== 'lecturer') {
                              setInitialLevel('');
                            }
                          }}
                        >
                          <option value="lecturer">
                            Regular Lecturer (Recommended default)
                          </option>
                          <option value="hod">
                            Head of Department (HOD)
                            {currentHodForCreateDept
                              ? ` · Occupied: ${currentHodForCreateDept.full_name}`
                              : ' · Vacant'}
                          </option>
                          <option value="dean">
                            Faculty Dean
                            {currentDeanForCreateFaculty
                              ? ` · Occupied: ${currentDeanForCreateFaculty.full_name}`
                              : ' · Vacant'}
                          </option>
                          <option value="admin">
                            Portal Administrator
                            {currentPortalAdmin
                              ? ` · Occupied: ${currentPortalAdmin.full_name}`
                              : ' · Vacant'}
                          </option>
                        </select>
                      </div>

                      <div className="field">
                        <label htmlFor="modal-staff-faculty">Faculty</label>
                        <select
                          id="modal-staff-faculty"
                          value={facultyId}
                          disabled={role === 'admin'}
                          onChange={(e) => {
                            const nextFac = e.target.value;
                            setFacultyId(nextFac);
                            const matchingDept = departments.find(
                              (d) => d.faculty_id === nextFac
                            );
                            if (matchingDept) setDepartmentId(matchingDept.id);
                          }}
                        >
                          {faculties.map((f) => (
                            <option key={f.id} value={f.id}>
                              {f.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {role === 'lecturer' ? (
                      <div className="field">
                        <div className="field-header">
                          <label htmlFor="modal-staff-level">
                            Initial Level Advisor Class (Optional)
                          </label>
                          <span className="field-hint">
                            Skip to leave unassigned for HOD
                          </span>
                        </div>
                        <select
                          id="modal-staff-level"
                          value={initialLevel}
                          onChange={(e) => setInitialLevel(e.target.value)}
                        >
                          <option value="">
                            Skip — create as Unassigned Lecturer
                          </option>
                          {createLevelOptions.map((opt) => (
                            <option key={opt.level} value={String(opt.level)}>
                              {opt.level} Level Advisor
                              {opt.occupied
                                ? ` · Occupied by ${opt.advisorName || 'Advisor'}`
                                : ' · Available'}
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : null}

                    {/* Live Occupancy Warning Preview */}
                    {role === 'hod' && currentHodForCreateDept ? (
                      <div className="notice warning" style={{ marginTop: 0 }}>
                        <Icon name="alert" size={16} />
                        <span>
                          {currentHodForCreateDept.full_name} already leads{' '}
                          {selectedCreateDeptName}. Submitting will prompt to demote them
                          to Regular Lecturer.
                        </span>
                      </div>
                    ) : null}

                    {role === 'dean' && currentDeanForCreateFaculty ? (
                      <div className="notice warning" style={{ marginTop: 0 }}>
                        <Icon name="alert" size={16} />
                        <span>
                          {currentDeanForCreateFaculty.full_name} is already Dean of this
                          faculty. Submitting will ask you to confirm and pick their
                          fallback department.
                        </span>
                      </div>
                    ) : null}

                    {role === 'admin' && currentPortalAdmin ? (
                      <div className="notice error" style={{ marginTop: 0 }}>
                        <Icon name="alert" size={16} />
                        <span>
                          {currentPortalAdmin.full_name} is already the sole Portal
                          Administrator. Creating a second Admin is blocked.
                        </span>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>

              <div className="modal-footer-actions" style={{ marginTop: 4 }}>
                <button
                  type="button"
                  className="ghost-button"
                  disabled={creating}
                  onClick={() => setProvisionOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="primary-button"
                  disabled={creating}
                >
                  <Icon name="checkCircle" size={16} />
                  <span>
                    {creating
                      ? 'Provisioning account…'
                      : role === 'lecturer' && !initialLevel
                        ? 'Create lecturer account'
                        : 'Create & assign account'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Centered Validation Alert Modal ("Already assigned", self-Admin lock, errors) */}
      <ValidationAlertModal
        open={Boolean(alertDialog)}
        title={alertDialog?.title || 'Action blocked'}
        message={alertDialog?.message || ''}
        detail={alertDialog?.detail}
        tone={alertDialog?.tone || 'warning'}
        onClose={() => setAlertDialog(null)}
      />

      {/* Single-Holder Role Reassignment Confirmation Modal */}
      <RoleReassignConfirmModal
        open={Boolean(reassignDialog)}
        title={reassignDialog?.title || 'Confirm role reassignment?'}
        description={reassignDialog?.description || ''}
        currentHolderName={reassignDialog?.currentHolder.full_name || ''}
        currentHolderStaffId={reassignDialog?.currentHolder.staff_id}
        currentRoleLabel={
          reassignDialog?.currentHolder.role === 'hod'
            ? `Head of Department · ${
                reassignDialog.currentHolder.department_name || 'Department'
              }`
            : `Faculty Dean · ${
                reassignDialog?.currentHolder.faculty_name || 'Faculty'
              }`
        }
        demotedRoleLabel="Regular Lecturer"
        newAssigneeName={reassignDialog?.newAssigneeName || ''}
        newAssigneeStaffId={reassignDialog?.newAssigneeStaffId}
        newRoleLabel={
          reassignDialog ? ROLE_LABELS[reassignDialog.newRole] : ''
        }
        consequenceNote={reassignDialog?.consequenceNote}
        requiresFallbackDepartment={reassignDialog?.requiresFallbackDepartment}
        departments={departments}
        fallbackDepartmentId={reassignDialog?.fallbackDepartmentId || ''}
        onFallbackDepartmentChange={(nextDeptId) =>
          setReassignDialog((prev) =>
            prev ? { ...prev, fallbackDepartmentId: nextDeptId } : null
          )
        }
        busy={Boolean(savingId) || creating}
        confirmLabel="Confirm & reassign role"
        onCancel={() => setReassignDialog(null)}
        onConfirm={handleConfirmReassign}
      />
    </div>
  );
}
