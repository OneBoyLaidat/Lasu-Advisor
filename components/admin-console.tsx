'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import type {
  AdminStatsSummary,
  DepartmentClassOption,
  DepartmentOption,
  FacultyOption,
  Role,
  StaffMemberRecord,
} from '@/lib/types';
import { Icon } from './icons';

type StaffRole = Exclude<Role, 'student'>;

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

export function AdminConsole({
  initialStats,
  initialStaff,
  initialFaculties,
  initialDepartments,
  initialClasses,
  mode = 'dashboard',
}: {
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

  // Provision User Modal state
  const [provisionOpen, setProvisionOpen] = useState(false);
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
  const [createStatus, setCreateStatus] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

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

  const filteredCreateDepartments = useMemo(() => {
    if (!facultyId) return departments;
    return departments.filter((d) => d.faculty_id === facultyId);
  }, [departments, facultyId]);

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

  async function handleCreateStaff(e: React.FormEvent) {
    e.preventDefault();
    if (creating) return;
    setCreating(true);
    setCreateStatus(null);

    try {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName,
          email,
          staffId,
          password,
          role,
          facultyId: facultyId || null,
          departmentId:
            role === 'lecturer' || role === 'hod' ? departmentId || null : null,
          initialLevel: role === 'lecturer' && initialLevel ? initialLevel : null,
        }),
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
        setCreateStatus({
          type: 'error',
          text: data.error || 'Could not create and assign staff account.',
        });
        return;
      }

      applyPayload(data);
      setCreateStatus({
        type: 'success',
        text: `Provisioned ${fullName.trim()} (${staffId.trim().toUpperCase()}) as ${ROLE_LABELS[role]}${
          role === 'lecturer' && initialLevel ? ` · ${initialLevel}L Level Advisor` : ''
        }.`,
      });
      setFullName('');
      setEmail('');
      setStaffId('');
      setPassword('');
      setInitialLevel('');
    } finally {
      setCreating(false);
    }
  }

  async function handleSaveAssignment(member: StaffMemberRecord) {
    const draft = rowEdits[member.id] ?? {
      role: member.role,
      department_id: member.department_id ?? '',
      faculty_id: member.faculty_id ?? faculties[0]?.id ?? '',
    };

    setSavingId(member.id);
    setDirectoryStatus(null);
    try {
      const res = await fetch('/api/admin/staff', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          staffUserId: member.id,
          role: draft.role,
          facultyId: draft.faculty_id || null,
          departmentId:
            draft.role === 'lecturer' || draft.role === 'hod'
              ? draft.department_id || null
              : null,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        stats?: AdminStatsSummary;
        staff?: StaffMemberRecord[];
        classes?: DepartmentClassOption[];
      };

      if (!res.ok) {
        setDirectoryStatus({
          type: 'error',
          text: data.error || 'Unable to update staff assignment.',
        });
        return;
      }

      applyPayload(data);
      setRowEdits((prev) => {
        const next = { ...prev };
        delete next[member.id];
        return next;
      });
      setDirectoryStatus({
        type: 'success',
        text: `Updated ${member.full_name} to ${ROLE_LABELS[draft.role]}.`,
      });
    } finally {
      setSavingId(null);
    }
  }

  async function handleHierarchyCreate(
    entity: 'faculty' | 'department' | 'class',
    e: React.FormEvent
  ) {
    e.preventDefault();
    if (hierarchyBusy) return;
    setHierarchyBusy(true);
    setHierarchyStatus(null);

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
        setHierarchyStatus({
          type: 'error',
          text: data.error || 'Could not update organizational hierarchy.',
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
          text: `Added department "${newDeptName.trim()}" (${newDeptCode.trim().toUpperCase()}) with 100L–500L cohorts.`,
        });
        setNewDeptName('');
        setNewDeptCode('');
      } else {
        setHierarchyStatus({
          type: 'success',
          text: `Activated ${newClassLevel}L class cohort.`,
        });
      }
    } finally {
      setHierarchyBusy(false);
    }
  }

  async function handleToggleClass(cls: DepartmentClassOption) {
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
        setHierarchyStatus({
          type: 'error',
          text: data.error || 'Unable to toggle class status.',
        });
        return;
      }
      applyPayload(data);
    } finally {
      setHierarchyBusy(false);
    }
  }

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
          <strong className="metric-value mono">{stats.students}</strong>
          <span className="metric-note">Enrolled student accounts</span>
        </article>

        <article className="card metric-card">
          <div className="metric-top">
            <span className="metric-label">Total Staff</span>
            <span className="metric-icon">
              <Icon name="users" size={17} />
            </span>
          </div>
          <strong className="metric-value mono">{stats.staff}</strong>
          <span className="metric-note">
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
          <strong className="metric-value mono">{stats.deans}</strong>
          <span className="metric-note">{stats.faculties} active facultie(s)</span>
        </article>

        <article className="card metric-card">
          <div className="metric-top">
            <span className="metric-label">Level Advisors</span>
            <span className="metric-icon">
              <Icon name="award" size={17} />
            </span>
          </div>
          <strong className="metric-value mono">{stats.level_advisors}</strong>
          <span className="metric-note">{stats.classes} configured class cohorts</span>
        </article>

        <article className="card metric-card">
          <div className="metric-top">
            <span className="metric-label">HODs</span>
            <span className="metric-icon">
              <Icon name="shield" size={17} />
            </span>
          </div>
          <strong className="metric-value mono">{stats.hods}</strong>
          <span className="metric-note">{stats.departments} departments</span>
        </article>
      </section>

      {/* Admin Quick Action Bar: Provision Account + Configure Hierarchy + Reset Queue */}
      <section className="card panel admin-action-bar" aria-label="Administration actions">
        <div className="admin-action-copy">
          <strong>Organization &amp; user provisioning</strong>
          <span className="dash-sem-meta">
            {stats.faculties} faculties · {stats.departments} departments · {stats.classes}{' '}
            class cohorts (100L–500L) · Student CGPA &amp; results restricted
          </span>
        </div>

        <div className="admin-action-buttons">
          <button
            type="button"
            className="primary-button"
            onClick={() => {
              setProvisionOpen(true);
              setCreateStatus(null);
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
        <section
          className="card panel"
          aria-labelledby="org-hierarchy-heading"
        >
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
                  Configure faculties, departments, and 100L–500L class cohorts across
                  the university.
                </p>
              </div>
            </div>

            <div className="dm-tabs" role="tablist" aria-label="Hierarchy entities">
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
                          <td className="mono num-col">{deptCount}</td>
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
                          <td className="mono">
                            <strong>{d.code}</strong>
                          </td>
                          <td>{d.name}</td>
                          <td style={{ color: 'var(--muted)' }}>{facName}</td>
                          <td className="mono num-col">{clsCount}</td>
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
                  {[100, 200, 300, 400, 500].map((lvl) => (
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
                        <td className="mono">{cls.level}L</td>
                        <td>
                          {cls.assigned_advisor_name ? (
                            cls.assigned_advisor_name
                          ) : (
                            <span style={{ color: 'var(--warning)' }}>Unassigned</span>
                          )}
                        </td>
                        <td className="mono num-col">{cls.student_count}</td>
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
                Filter staff by position or department and review assigned classes.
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
            <Icon name="users" size={22} />
            <span>No staff accounts match the active filters.</span>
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
                      <td className="mono">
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
                              setRowEdits((prev) => ({
                                ...prev,
                                [member.id]: {
                                  ...draft,
                                  role: nextRole,
                                  department_id:
                                    nextRole === 'lecturer' || nextRole === 'hod'
                                      ? draft.department_id ||
                                        departments[0]?.id ||
                                        ''
                                      : '',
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
                      <td className="mono" style={{ fontSize: 12.5 }}>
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
                          className={isDirty ? 'primary-button' : 'ghost-button'}
                          disabled={!isDirty || savingId === member.id}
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

      {/* Provision User Account Modal */}
      {provisionOpen ? (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="provision-modal-title"
        >
          <div className="card modal-card">
            <div className="modal-header">
              <div>
                <h2 className="panel-title" id="provision-modal-title">
                  Provision staff account
                </h2>
                <p className="panel-copy">
                  Create a Dean, HOD, Lecturer, or Level Advisor account directly in
                  Supabase Auth.
                </p>
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label="Close modal"
                onClick={() => setProvisionOpen(false)}
              >
                <Icon name="x" size={18} />
              </button>
            </div>

            <form className="message-form" onSubmit={handleCreateStaff}>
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
                  <label htmlFor="modal-staff-id">Staff ID</label>
                  <input
                    id="modal-staff-id"
                    type="text"
                    required
                    minLength={3}
                    className="mono"
                    value={staffId}
                    onChange={(e) => setStaffId(e.target.value.toUpperCase())}
                    placeholder="LASU/CSC/018"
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

                <div className="field">
                  <label htmlFor="modal-staff-role">Role</label>
                  <select
                    id="modal-staff-role"
                    value={role}
                    onChange={(e) => setRole(e.target.value as StaffRole)}
                  >
                    <option value="lecturer">Lecturer / Level Advisor</option>
                    <option value="hod">Head of Department (HOD)</option>
                    <option value="dean">Faculty Dean</option>
                    <option value="admin">Portal Administrator</option>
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

                {role === 'lecturer' || role === 'hod' ? (
                  <div className="field">
                    <label htmlFor="modal-staff-dept">Department</label>
                    <select
                      id="modal-staff-dept"
                      value={departmentId}
                      onChange={(e) => setDepartmentId(e.target.value)}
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

                {role === 'lecturer' ? (
                  <div className="field">
                    <label htmlFor="modal-staff-level">
                      Initial Level Advisor Class (Optional)
                    </label>
                    <select
                      id="modal-staff-level"
                      value={initialLevel}
                      onChange={(e) => setInitialLevel(e.target.value)}
                    >
                      <option value="">Unassigned Lecturer</option>
                      {[100, 200, 300, 400, 500].map((lvl) => (
                        <option key={lvl} value={String(lvl)}>
                          {lvl} Level Advisor
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}
              </div>

              {createStatus ? (
                <div
                  className={`notice ${createStatus.type === 'error' ? 'error' : ''}`}
                  role={createStatus.type === 'error' ? 'alert' : 'status'}
                >
                  <Icon
                    name={createStatus.type === 'error' ? 'alert' : 'checkCircle'}
                    size={16}
                  />
                  <span>{createStatus.text}</span>
                </div>
              ) : null}

              <div className="meeting-form-actions">
                <button
                  type="button"
                  className="ghost-button"
                  onClick={() => setProvisionOpen(false)}
                >
                  Close
                </button>
                <button
                  type="submit"
                  className="primary-button"
                  disabled={creating}
                >
                  <Icon name="checkCircle" size={16} />
                  <span>
                    {creating ? 'Provisioning account…' : 'Create & assign account'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
