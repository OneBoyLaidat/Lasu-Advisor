'use client';

import { useMemo, useState } from 'react';
import type {
  DepartmentOption,
  FacultyOption,
  Role,
  StaffMemberRecord,
} from '@/lib/types';
import { Icon } from './icons';

type StaffRole = Exclude<Role, 'student'>;

const ROLE_LABELS: Record<StaffRole, string> = {
  lecturer: 'Level Advisor (Lecturer)',
  hod: 'Head of Department (HOD)',
  dean: 'Faculty Dean',
  admin: 'Portal Administrator',
};

export function StaffManagementView({
  initialStaff,
  faculties,
  departments,
}: {
  initialStaff: StaffMemberRecord[];
  faculties: FacultyOption[];
  departments: DepartmentOption[];
}) {
  const [staff, setStaff] = useState<StaffMemberRecord[]>(initialStaff);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('all');

  // Create staff form state
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [staffId, setStaffId] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<StaffRole>('lecturer');
  const [facultyId, setFacultyId] = useState<string>(faculties[0]?.id ?? '');
  const [departmentId, setDepartmentId] = useState<string>(departments[0]?.id ?? '');
  const [creating, setCreating] = useState(false);
  const [createStatus, setCreateStatus] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Per-row editing state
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
      if (roleFilter !== 'all' && member.role !== roleFilter) return false;
      if (!q) return true;
      return (
        member.full_name.toLowerCase().includes(q) ||
        member.email.toLowerCase().includes(q) ||
        member.staff_id.toLowerCase().includes(q) ||
        (member.department_name || '').toLowerCase().includes(q)
      );
    });
  }, [staff, search, roleFilter]);

  const lecturerCount = staff.filter((s) => s.role === 'lecturer').length;
  const leadershipCount = staff.filter(
    (s) => s.role === 'hod' || s.role === 'dean'
  ).length;
  const adminCount = staff.filter((s) => s.role === 'admin').length;

  async function handleCreateStaff(e: React.FormEvent) {
    e.preventDefault();
    if (creating) return;
    setCreating(true);
    setCreateStatus(null);

    try {
      const res = await fetch('/api/admin/staff', {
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
            role === 'lecturer' || role === 'hod'
              ? departmentId || null
              : role === 'dean'
                ? null
                : null,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        staff?: StaffMemberRecord[];
      };

      if (!res.ok) {
        setCreateStatus({
          type: 'error',
          text: data.error || 'Could not create and assign staff account.',
        });
        return;
      }

      if (data.staff) setStaff(data.staff);
      setCreateStatus({
        type: 'success',
        text: `Staff account created for ${fullName.trim()} (${staffId.trim().toUpperCase()}) as ${ROLE_LABELS[role]}. Active immediately on Supabase.`,
      });
      setFullName('');
      setEmail('');
      setStaffId('');
      setPassword('');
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
        staff?: StaffMemberRecord[];
      };

      if (!res.ok) {
        setDirectoryStatus({
          type: 'error',
          text: data.error || 'Unable to update staff assignment.',
        });
        return;
      }

      if (data.staff) setStaff(data.staff);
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

  return (
    <main className="page">
      <header className="dash-header">
        <div className="dash-title-group">
          <span className="eyebrow">
            <Icon name="shield" size={13} />
            <span>ADMINISTRATOR STAFF CONSOLE</span>
          </span>
          <h1 className="dash-title">Staff accounts &amp; assignments</h1>
          <p className="dash-subtitle">
            Create staff accounts and assign roles, faculties, and departments
            directly on Supabase. Student academic results remain restricted to
            academic staff.
          </p>
        </div>
      </header>

      <section className="results-summary-grid" aria-label="Staff metrics">
        <article className="card metric-card">
          <div className="metric-top">
            <span className="metric-label">Total Staff Accounts</span>
            <span className="metric-icon">
              <Icon name="users" size={17} />
            </span>
          </div>
          <strong className="metric-value">{staff.length}</strong>
          <span className="metric-note">Active portal staff profiles</span>
        </article>

        <article className="card metric-card">
          <div className="metric-top">
            <span className="metric-label">Level Advisors</span>
            <span className="metric-icon">
              <Icon name="graduation" size={17} />
            </span>
          </div>
          <strong className="metric-value">{lecturerCount}</strong>
          <span className="metric-note">Lecturers eligible for cohorts</span>
        </article>

        <article className="card metric-card">
          <div className="metric-top">
            <span className="metric-label">HODs &amp; Deans</span>
            <span className="metric-icon">
              <Icon name="building" size={17} />
            </span>
          </div>
          <strong className="metric-value">{leadershipCount}</strong>
          <span className="metric-note">Department &amp; faculty leadership</span>
        </article>

        <article className="card metric-card">
          <div className="metric-top">
            <span className="metric-label">Administrators</span>
            <span className="metric-icon">
              <Icon name="shield" size={17} />
            </span>
          </div>
          <strong className="metric-value">{adminCount}</strong>
          <span className="metric-note">System &amp; recovery operators</span>
        </article>
      </section>

      <div className="results-stack">
        {/* Create & Assign New Staff Account */}
        <section className="card panel" aria-labelledby="create-staff-heading">
          <div className="panel-header">
            <div className="panel-title-wrap">
              <div className="panel-icon">
                <Icon name="plus" size={19} />
              </div>
              <div>
                <h2 className="panel-title" id="create-staff-heading">
                  Create &amp; assign staff account
                </h2>
                <p className="panel-copy">
                  Provision a confirmed Supabase Auth account and institutional
                  staff profile in one step.
                </p>
              </div>
            </div>
          </div>

          <form className="message-form" onSubmit={handleCreateStaff}>
            <div className="form-grid-2">
              <div className="field">
                <label htmlFor="staff-full-name">Full name</label>
                <input
                  id="staff-full-name"
                  type="text"
                  required
                  minLength={2}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Dr. Folake Adeola"
                />
              </div>

              <div className="field">
                <label htmlFor="staff-email">Institutional email</label>
                <input
                  id="staff-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="f.adeola@lasu.edu.ng"
                />
              </div>

              <div className="field">
                <label htmlFor="staff-id">Staff ID</label>
                <input
                  id="staff-id"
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
                <label htmlFor="staff-password">Initial password</label>
                <input
                  id="staff-password"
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
                <label htmlFor="staff-role">Assigned role</label>
                <select
                  id="staff-role"
                  value={role}
                  onChange={(e) => setRole(e.target.value as StaffRole)}
                >
                  <option value="lecturer">Level Advisor (Lecturer)</option>
                  <option value="hod">Head of Department (HOD)</option>
                  <option value="dean">Faculty Dean</option>
                  <option value="admin">Portal Administrator</option>
                </select>
              </div>

              <div className="field">
                <label htmlFor="staff-faculty">Faculty</label>
                <select
                  id="staff-faculty"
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
                  <label htmlFor="staff-department">Department</label>
                  <select
                    id="staff-department"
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
            </div>

            <div className="card-actions">
              <button
                type="submit"
                className="primary-button"
                disabled={creating}
              >
                <Icon name="checkCircle" size={16} />
                <span>
                  {creating ? 'Creating staff account…' : 'Create & assign account'}
                </span>
              </button>
            </div>
          </form>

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
        </section>

        {/* Staff Directory & Role/Department Reassignment */}
        <section className="card panel" aria-labelledby="staff-directory-heading">
          <div className="panel-header">
            <div className="panel-title-wrap">
              <div className="panel-icon">
                <Icon name="users" size={19} />
              </div>
              <div>
                <h2 className="panel-title" id="staff-directory-heading">
                  Staff directory &amp; role assignments
                </h2>
                <p className="panel-copy">
                  Update role, faculty, or departmental placement for existing
                  staff members. Cohort level assignment is managed by each
                  Head of Department.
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
                  placeholder="Search name, staff ID, dept…"
                  aria-label="Search staff directory"
                />
              </div>

              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                aria-label="Filter staff by role"
                style={{ minHeight: 38, padding: '6px 10px' }}
              >
                <option value="all">All roles</option>
                <option value="lecturer">Level Advisors</option>
                <option value="hod">HODs</option>
                <option value="dean">Deans</option>
                <option value="admin">Admins</option>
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
              <span>No staff members match the current filter.</span>
            </div>
          ) : (
            <div className="results-table-wrap">
              <table className="results-table">
                <thead>
                  <tr>
                    <th>Staff ID</th>
                    <th>Name &amp; Email</th>
                    <th>Role</th>
                    <th>Department</th>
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
                                      ? draft.department_id || departments[0]?.id || ''
                                      : '',
                                },
                              }));
                            }}
                          >
                            <option value="lecturer">Level Advisor</option>
                            <option value="hod">HOD</option>
                            <option value="dean">Dean</option>
                            <option value="admin">Admin</option>
                          </select>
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
                          ) : (
                            <span style={{ color: 'var(--muted)', fontSize: 12.5 }}>
                              {draft.role === 'dean'
                                ? member.faculty_name || faculties[0]?.name || 'Faculty-wide'
                                : 'University-wide'}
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
      </div>
    </main>
  );
}
