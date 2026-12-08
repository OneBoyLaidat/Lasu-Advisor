'use client';

import { useEffect, useMemo, useState } from 'react';
import type { CoverageClassRow, CoverageLecturerRow } from '@/lib/types';
import { Icon } from './icons';

export type CoverageModalTab =
  | 'unassigned_levels'
  | 'assigned_levels'
  | 'unassigned_lecturers'
  | 'all_lecturers';

export function AssignmentCoverageModal({
  open,
  onClose,
  title,
  subtitle,
  initialTab,
  classCoverage,
  lecturerRoster,
  showDepartmentColumn = false,
  onAssignLevel,
  onAssignLecturer,
  onUnassignLevel,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  initialTab: CoverageModalTab;
  classCoverage: CoverageClassRow[];
  lecturerRoster: CoverageLecturerRow[];
  showDepartmentColumn?: boolean;
  onAssignLevel?: (level: number) => void;
  onAssignLecturer?: (staffId: string) => void;
  onUnassignLevel?: (level: number, advisorName: string | null) => void;
}) {
  const [activeTab, setActiveTab] = useState<CoverageModalTab>(initialTab);
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('all');

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
      setSearch('');
      setDeptFilter('all');
    }
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const departments = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of classCoverage) {
      map.set(row.department_id, `${row.department_name} (${row.department_code})`);
    }
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [classCoverage]);

  const unassignedLevels = useMemo(
    () => classCoverage.filter((c) => !c.assigned),
    [classCoverage]
  );
  const assignedLevels = useMemo(
    () => classCoverage.filter((c) => c.assigned),
    [classCoverage]
  );
  const unassignedLecturers = useMemo(
    () => lecturerRoster.filter((l) => !l.is_assigned),
    [lecturerRoster]
  );

  const query = search.trim().toLowerCase();

  const filteredClassRows = useMemo(() => {
    const base = activeTab === 'assigned_levels' ? assignedLevels : unassignedLevels;
    return base.filter((row) => {
      if (deptFilter !== 'all' && row.department_id !== deptFilter) return false;
      if (!query) return true;
      return (
        `${row.level} level`.includes(query) ||
        `${row.level}l`.includes(query) ||
        row.department_name.toLowerCase().includes(query) ||
        row.department_code.toLowerCase().includes(query) ||
        (row.advisor_name?.toLowerCase().includes(query) ?? false) ||
        (row.advisor_staff_id?.toLowerCase().includes(query) ?? false)
      );
    });
  }, [activeTab, assignedLevels, unassignedLevels, deptFilter, query]);

  const filteredLecturers = useMemo(() => {
    const base =
      activeTab === 'unassigned_lecturers' ? unassignedLecturers : lecturerRoster;
    return base.filter((lec) => {
      if (deptFilter !== 'all' && lec.department_id !== deptFilter) return false;
      if (!query) return true;
      return (
        lec.full_name.toLowerCase().includes(query) ||
        (lec.staff_id?.toLowerCase().includes(query) ?? false) ||
        (lec.department_name?.toLowerCase().includes(query) ?? false) ||
        (lec.email?.toLowerCase().includes(query) ?? false)
      );
    });
  }, [activeTab, unassignedLecturers, lecturerRoster, deptFilter, query]);

  if (!open) return null;

  const isLevelTab =
    activeTab === 'unassigned_levels' || activeTab === 'assigned_levels';

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="coverage-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="card modal-card modal-card-wide">
        <div className="modal-header">
          <div>
            <h2 className="panel-title" id="coverage-modal-title">
              {title}
            </h2>
            {subtitle ? <p className="panel-copy">{subtitle}</p> : null}
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="Close assignment coverage modal"
            onClick={onClose}
          >
            <Icon name="x" size={18} />
          </button>
        </div>

        <div className="modal-tabs" role="tablist" aria-label="Coverage views">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'unassigned_levels'}
            className={activeTab === 'unassigned_levels' ? 'active' : ''}
            onClick={() => setActiveTab('unassigned_levels')}
          >
            Unassigned Levels ({unassignedLevels.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'assigned_levels'}
            className={activeTab === 'assigned_levels' ? 'active' : ''}
            onClick={() => setActiveTab('assigned_levels')}
          >
            Assigned Levels ({assignedLevels.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'unassigned_lecturers'}
            className={activeTab === 'unassigned_lecturers' ? 'active' : ''}
            onClick={() => setActiveTab('unassigned_lecturers')}
          >
            Unassigned Lecturers ({unassignedLecturers.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'all_lecturers'}
            className={activeTab === 'all_lecturers' ? 'active' : ''}
            onClick={() => setActiveTab('all_lecturers')}
          >
            All Lecturers ({lecturerRoster.length})
          </button>
        </div>

        <div className="staff-filter-bar" style={{ marginBottom: 14 }}>
          <div className="dm-search-wrap" style={{ flex: 1, minWidth: 220 }}>
            <span className="dm-search-icon">
              <Icon name="search" size={15} />
            </span>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                isLevelTab
                  ? 'Filter by level (e.g. 200L), department, or advisor…'
                  : 'Filter by lecturer name, Staff ID, or department…'
              }
              aria-label="Filter assignment coverage"
            />
          </div>

          {showDepartmentColumn && departments.length > 1 ? (
            <select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              aria-label="Filter by department"
              style={{ maxWidth: 260 }}
            >
              <option value="all">All departments ({departments.length})</option>
              {departments.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          ) : null}
        </div>

        {isLevelTab ? (
          filteredClassRows.length === 0 ? (
            <div className="empty-state">
              <Icon name="checkCircle" size={22} />
              <span>
                {activeTab === 'unassigned_levels'
                  ? 'Every level cohort in this scope currently has an assigned Level Advisor.'
                  : 'No assigned level cohorts match this filter.'}
              </span>
            </div>
          ) : (
            <div className="results-table-wrap" style={{ maxHeight: '52vh', overflowY: 'auto' }}>
              <table className="results-table dash-compact-table">
                <thead>
                  <tr>
                    {showDepartmentColumn ? <th>Department</th> : null}
                    <th>Level Cohort</th>
                    <th className="num-col">Students</th>
                    <th>Status</th>
                    <th>Assigned Advisor</th>
                    {onAssignLevel ? <th>Action</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {filteredClassRows.map((row) => (
                    <tr key={`${row.department_id}-${row.level}`}>
                      {showDepartmentColumn ? (
                        <td>
                          <strong>{row.department_name}</strong>{' '}
                          <span className="mono" style={{ color: 'var(--muted)' }}>
                            ({row.department_code})
                          </span>
                        </td>
                      ) : null}
                      <td>
                        <strong className="mono">{row.level} Level</strong>
                      </td>
                      <td className="mono num-col">{row.student_count}</td>
                      <td>
                        <span
                          className={`status-pill ${
                            row.assigned ? 'is-passed' : 'is-carryover'
                          }`}
                        >
                          {row.assigned ? 'Assigned' : 'Unassigned'}
                        </span>
                      </td>
                      <td>
                        {row.advisor_name ? (
                          <span>
                            <strong>{row.advisor_name}</strong>{' '}
                            {row.advisor_staff_id ? (
                              <span className="mono" style={{ color: 'var(--muted)' }}>
                                ({row.advisor_staff_id})
                              </span>
                            ) : null}
                          </span>
                        ) : (
                          <span style={{ color: 'var(--muted)' }}>Awaiting HOD assignment</span>
                        )}
                      </td>
                      {onAssignLevel || onUnassignLevel ? (
                        <td>
                          <div className="table-inline-actions">
                            {onAssignLevel ? (
                              <button
                                type="button"
                                className="secondary-button"
                                onClick={() => {
                                  onAssignLevel(row.level);
                                  onClose();
                                }}
                              >
                                {row.assigned ? 'Reassign' : 'Assign'}
                              </button>
                            ) : null}
                            {row.assigned && onUnassignLevel ? (
                              <button
                                type="button"
                                className="ghost-button"
                                onClick={() => {
                                  onClose();
                                  onUnassignLevel(row.level, row.advisor_name);
                                }}
                              >
                                Unassign
                              </button>
                            ) : null}
                          </div>
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : filteredLecturers.length === 0 ? (
          <div className="empty-state">
            <Icon name="checkCircle" size={22} />
            <span>
              {activeTab === 'unassigned_lecturers'
                ? 'All lecturers in this scope currently hold an active cohort advising assignment.'
                : 'No lecturers match this filter.'}
            </span>
          </div>
        ) : (
          <div className="results-table-wrap" style={{ maxHeight: '52vh', overflowY: 'auto' }}>
            <table className="results-table dash-compact-table">
              <thead>
                <tr>
                  <th>Lecturer</th>
                  <th>Staff ID</th>
                  {showDepartmentColumn ? <th>Department</th> : null}
                  <th>Assigned Levels</th>
                  <th className="num-col">Students</th>
                  <th>Status</th>
                  {onAssignLecturer || onUnassignLevel ? <th>Action</th> : null}
                </tr>
              </thead>
              <tbody>
                {filteredLecturers.map((lec) => (
                  <tr key={lec.id}>
                    <td>
                      <strong>{lec.full_name}</strong>
                      {lec.email ? (
                        <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                          {lec.email}
                        </div>
                      ) : null}
                    </td>
                    <td className="mono">{lec.staff_id || '—'}</td>
                    {showDepartmentColumn ? (
                      <td>{lec.department_name || '—'}</td>
                    ) : null}
                    <td className="mono">
                      {lec.assigned_levels.length > 0
                        ? lec.assigned_levels.map((l) => `${l}L`).join(', ')
                        : 'None'}
                    </td>
                    <td className="mono num-col">{lec.assigned_students}</td>
                    <td>
                      <span
                        className={`status-pill ${
                          lec.is_assigned ? 'is-passed' : 'is-carryover'
                        }`}
                      >
                        {lec.is_assigned ? 'Assigned' : 'Unassigned'}
                      </span>
                    </td>
                    {onAssignLecturer || onUnassignLevel ? (
                      <td>
                        <div className="table-inline-actions">
                          {!lec.is_assigned && lec.staff_id && onAssignLecturer ? (
                            <button
                              type="button"
                              className="secondary-button"
                              onClick={() => {
                                onAssignLecturer(lec.staff_id as string);
                                onClose();
                              }}
                            >
                              Assign cohort
                            </button>
                          ) : null}
                          {lec.is_assigned &&
                          lec.assigned_levels[0] !== undefined &&
                          onUnassignLevel ? (
                            <button
                              type="button"
                              className="ghost-button"
                              onClick={() => {
                                onClose();
                                onUnassignLevel(lec.assigned_levels[0], lec.full_name);
                              }}
                            >
                              Unassign {lec.assigned_levels[0]}L
                            </button>
                          ) : !onAssignLecturer ? (
                            <span style={{ color: 'var(--muted)', fontSize: 12 }}>—</span>
                          ) : null}
                        </div>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="meeting-form-actions" style={{ marginTop: 16 }}>
          <button type="button" className="ghost-button" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
