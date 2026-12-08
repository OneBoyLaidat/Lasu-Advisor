'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import type {
  CoverageClassRow,
  CoverageLecturerRow,
  DeanDashboardSummary,
  DeanDepartmentOverviewRow,
  DeanDepartmentRiskRow,
  DeanDepartmentStudentRow,
} from '@/lib/types';
import {
  AssignmentCoverageModal,
  type CoverageModalTab,
} from './assignment-coverage-modal';
import { Icon } from './icons';

type DrilldownTab = 'cohorts' | 'staff' | 'students';

export function DeanDashboardPanel({
  summary,
  initialRiskBreakdown,
  classCoverage = [],
  lecturerRoster = [],
  departmentCards = [],
  departmentStudents = [],
  onSelectDepartmentForMeeting,
  onOpenStudentProfile,
}: {
  summary: DeanDashboardSummary;
  initialRiskBreakdown: DeanDepartmentRiskRow[];
  classCoverage?: CoverageClassRow[];
  lecturerRoster?: CoverageLecturerRow[];
  departmentCards?: DeanDepartmentOverviewRow[];
  departmentStudents?: DeanDepartmentStudentRow[];
  onSelectDepartmentForMeeting?: (departmentId: string) => void;
  onOpenStudentProfile?: (userId: string) => void;
}) {
  const [riskModalOpen, setRiskModalOpen] = useState(false);
  const [riskRows, setRiskRows] = useState<DeanDepartmentRiskRow[]>(
    initialRiskBreakdown
  );
  const [loadingRisk, setLoadingRisk] = useState(false);
  const [riskError, setRiskError] = useState<string | null>(null);

  const [coverageOpen, setCoverageOpen] = useState(false);
  const [coverageTab, setCoverageTab] =
    useState<CoverageModalTab>('unassigned_levels');
  const [liveCoverage, setLiveCoverage] =
    useState<CoverageClassRow[]>(classCoverage);
  const [liveRoster, setLiveRoster] =
    useState<CoverageLecturerRow[]>(lecturerRoster);
  const [liveDeptCards, setLiveDeptCards] =
    useState<DeanDepartmentOverviewRow[]>(departmentCards);
  const [liveDeptStudents, setLiveDeptStudents] =
    useState<DeanDepartmentStudentRow[]>(departmentStudents);

  const [drilldownOpen, setDrilldownOpen] = useState(false);
  const [drilldownDeptId, setDrilldownDeptId] = useState<string>('all');
  const [drilldownTab, setDrilldownTab] = useState<DrilldownTab>('cohorts');
  const [drilldownSearch, setDrilldownSearch] = useState('');
  const [loadingDrilldown, setLoadingDrilldown] = useState(false);

  useEffect(() => {
    if (!drilldownOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setDrilldownOpen(false);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drilldownOpen]);

  function refreshDeanSummary(withSpinner = false) {
    if (withSpinner) setLoadingDrilldown(true);
    fetch('/api/dean/dashboard-summary', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            classCoverage?: CoverageClassRow[];
            lecturerRoster?: CoverageLecturerRow[];
            departmentCards?: DeanDepartmentOverviewRow[];
            departmentStudents?: DeanDepartmentStudentRow[];
          } | null
        ) => {
          if (data?.classCoverage) setLiveCoverage(data.classCoverage);
          if (data?.lecturerRoster) setLiveRoster(data.lecturerRoster);
          if (data?.departmentCards) setLiveDeptCards(data.departmentCards);
          if (data?.departmentStudents) setLiveDeptStudents(data.departmentStudents);
        }
      )
      .catch(() => {
        // Keep initial SSR data on transient failure
      })
      .finally(() => {
        if (withSpinner) setLoadingDrilldown(false);
      });
  }

  function openCoverage(tab: CoverageModalTab) {
    setCoverageTab(tab);
    setCoverageOpen(true);
    refreshDeanSummary(false);
  }

  function openDepartmentDrilldown(
    departmentId: string,
    tab: DrilldownTab = 'cohorts'
  ) {
    setDrilldownDeptId(departmentId);
    setDrilldownTab(tab);
    setDrilldownSearch('');
    setDrilldownOpen(true);
    refreshDeanSummary(liveDeptCards.length === 0);
  }

  async function openRiskBreakdown() {
    setRiskModalOpen(true);
    setRiskError(null);
    setLoadingRisk(true);
    try {
      const res = await fetch('/api/dean/cgpa-risk-breakdown', {
        cache: 'no-store',
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        setRiskError(
          errData.error || 'Unable to refresh department CGPA risk breakdown.'
        );
        return;
      }
      const data = (await res.json()) as {
        departments?: DeanDepartmentRiskRow[];
      };
      if (data.departments) {
        setRiskRows(data.departments);
      }
    } finally {
      setLoadingRisk(false);
    }
  }

  const drilldownQuery = drilldownSearch.trim().toLowerCase();

  const filteredHods = useMemo(() => {
    return liveDeptCards.filter((dept) => {
      if (drilldownDeptId !== 'all' && dept.department_id !== drilldownDeptId) {
        return false;
      }
      if (!drilldownQuery) return true;
      return (
        dept.department_name.toLowerCase().includes(drilldownQuery) ||
        dept.department_code.toLowerCase().includes(drilldownQuery) ||
        (dept.hod?.full_name.toLowerCase().includes(drilldownQuery) ?? false) ||
        (dept.hod?.staff_id?.toLowerCase().includes(drilldownQuery) ?? false)
      );
    });
  }, [liveDeptCards, drilldownDeptId, drilldownQuery]);

  const filteredCohorts = useMemo(() => {
    return liveCoverage.filter((row) => {
      if (drilldownDeptId !== 'all' && row.department_id !== drilldownDeptId) {
        return false;
      }
      if (!drilldownQuery) return true;
      return (
        `${row.level} level`.includes(drilldownQuery) ||
        `${row.level}l`.includes(drilldownQuery) ||
        row.department_name.toLowerCase().includes(drilldownQuery) ||
        row.department_code.toLowerCase().includes(drilldownQuery) ||
        (row.advisor_name?.toLowerCase().includes(drilldownQuery) ?? false)
      );
    });
  }, [liveCoverage, drilldownDeptId, drilldownQuery]);

  const filteredLecturers = useMemo(() => {
    return liveRoster.filter((lec) => {
      if (drilldownDeptId !== 'all' && lec.department_id !== drilldownDeptId) {
        return false;
      }
      if (!drilldownQuery) return true;
      return (
        lec.full_name.toLowerCase().includes(drilldownQuery) ||
        (lec.staff_id?.toLowerCase().includes(drilldownQuery) ?? false) ||
        (lec.department_name?.toLowerCase().includes(drilldownQuery) ?? false) ||
        (lec.email?.toLowerCase().includes(drilldownQuery) ?? false)
      );
    });
  }, [liveRoster, drilldownDeptId, drilldownQuery]);

  const filteredStudents = useMemo(() => {
    return liveDeptStudents.filter((st) => {
      if (drilldownDeptId !== 'all' && st.department_id !== drilldownDeptId) {
        return false;
      }
      if (!drilldownQuery) return true;
      return (
        st.full_name.toLowerCase().includes(drilldownQuery) ||
        st.matric_no.toLowerCase().includes(drilldownQuery) ||
        st.department_name.toLowerCase().includes(drilldownQuery) ||
        st.department_code.toLowerCase().includes(drilldownQuery) ||
        `${st.level}l`.includes(drilldownQuery) ||
        (st.advisor_name?.toLowerCase().includes(drilldownQuery) ?? false)
      );
    });
  }, [liveDeptStudents, drilldownDeptId, drilldownQuery]);

  const selectedDeptForModal = useMemo(
    () =>
      drilldownDeptId !== 'all'
        ? liveDeptCards.find((d) => d.department_id === drilldownDeptId) ?? null
        : null,
    [liveDeptCards, drilldownDeptId]
  );

  return (
    <>
      <section
        className="dean-kpi-grid"
        aria-label="Faculty Dean oversight summary cards"
      >
        <button
          type="button"
          className="card metric-card kpi-card-brand coverage-trigger-card"
          onClick={() => openCoverage('all_lecturers')}
          aria-haspopup="dialog"
        >
          <div className="metric-top">
            <span className="metric-label">Total Level Advisors</span>
            <span className="metric-icon">
              <Icon name="award" size={17} />
            </span>
          </div>
          <strong className="metric-value mono">
            {summary.total_level_advisors}
          </strong>
          <span className="metric-note">
            Active across {summary.department_count} faculty dept(s) · Click to view roster
          </span>
        </button>

        <button
          type="button"
          className="card metric-card coverage-trigger-card"
          onClick={() => openCoverage('assigned_levels')}
          aria-haspopup="dialog"
        >
          <div className="metric-top">
            <span className="metric-label">Assigned Classes</span>
            <span className="metric-icon">
              <Icon name="checkCircle" size={17} />
            </span>
          </div>
          <strong className="metric-value mono">{summary.assigned_classes}</strong>
          <span className="metric-note">
            100L–400L cohorts with advisor · Click to inspect
          </span>
        </button>

        <button
          type="button"
          className={`card metric-card coverage-trigger-card ${
            summary.unassigned_classes > 0 ? 'kpi-card-warning' : ''
          }`}
          onClick={() => openCoverage('unassigned_levels')}
          aria-haspopup="dialog"
        >
          <div className="metric-top">
            <span className="metric-label">Unassigned Classes</span>
            <span className="metric-icon">
              <Icon name="layers" size={17} />
            </span>
          </div>
          <strong className="metric-value mono">{summary.unassigned_classes}</strong>
          <span className="metric-note">
            Cohorts awaiting advisor coverage · Click to inspect
          </span>
        </button>

        <button
          type="button"
          className={`card metric-card coverage-trigger-card ${
            summary.unassigned_lecturers > 0 ? 'kpi-card-warning' : ''
          }`}
          onClick={() => openCoverage('unassigned_lecturers')}
          aria-haspopup="dialog"
        >
          <div className="metric-top">
            <span className="metric-label">Unassigned Lecturers</span>
            <span className="metric-icon">
              <Icon name="users" size={17} />
            </span>
          </div>
          <strong className="metric-value mono">
            {summary.unassigned_lecturers}
          </strong>
          <span className="metric-note">
            Faculty lecturers with 0 cohort duty · Click to inspect
          </span>
        </button>

        <button
          type="button"
          className={`card metric-card coverage-trigger-card ${
            summary.departments_without_advisor > 0 ? 'kpi-card-warning' : ''
          }`}
          onClick={() => openCoverage('unassigned_levels')}
          aria-haspopup="dialog"
        >
          <div className="metric-top">
            <span className="metric-label">Depts Without Advisor</span>
            <span className="metric-icon">
              <Icon name="building" size={17} />
            </span>
          </div>
          <strong className="metric-value mono">
            {summary.departments_without_advisor}
          </strong>
          <span className="metric-note">
            Departments with 0 assigned class advisors · Click to inspect
          </span>
        </button>

        <button
          type="button"
          className={`card metric-card dean-risk-trigger ${
            summary.departments_at_risk > 0 ? 'kpi-card-danger' : 'kpi-card-brand'
          }`}
          onClick={openRiskBreakdown}
          aria-haspopup="dialog"
        >
          <div className="metric-top">
            <span className="metric-label">Departments at CGPA Risk</span>
            <span className="metric-icon">
              <Icon name="alert" size={17} />
            </span>
          </div>
          <div className="metric-value-row">
            <strong className="metric-value mono">
              {summary.departments_at_risk}
            </strong>
            <span
              className={`kpi-class-badge ${
                summary.departments_at_risk > 0 ? 'tone-danger' : 'tone-brand'
              }`}
            >
              {summary.departments_at_risk > 0 ? 'View breakdown' : 'Nominal'}
            </span>
          </div>
          <span className="metric-note">
            Any student &lt; 2.40 or dept avg &lt; 2.40 · Click to inspect
          </span>
        </button>
      </section>

      {/* Faculty 5-Department Oversight Grid */}
      <section
        className="card panel dean-dept-section"
        aria-labelledby="dean-depts-heading"
      >
        <div className="panel-header">
          <div className="panel-title-wrap">
            <div className="panel-icon">
              <Icon name="building" size={18} />
            </div>
            <div>
              <h2 className="panel-title" id="dean-depts-heading">
                Faculty departments ({liveDeptCards.length})
              </h2>
              <p className="panel-copy">
                Inspect HODs, departmental lecturers, 100L–400L cohort coverage, and
                student standing across every department in{' '}
                {summary.faculty_name || 'your faculty'}.
              </p>
            </div>
          </div>

          <button
            type="button"
            className="secondary-button"
            onClick={() => openDepartmentDrilldown('all', 'cohorts')}
            aria-haspopup="dialog"
          >
            <Icon name="search" size={15} />
            <span>Filter all departments</span>
          </button>
        </div>

        {liveDeptCards.length === 0 ? (
          <div className="empty-state">
            <Icon name="building" size={22} />
            <span>
              No departments are currently linked to{' '}
              {summary.faculty_name || 'this faculty'}.
            </span>
          </div>
        ) : (
          <div className="dean-dept-grid">
            {liveDeptCards.map((dept) => (
              <article key={dept.department_id} className="dean-dept-card">
                <div className="dean-dept-card-head">
                  <div>
                    <div className="dean-dept-title-row">
                      <h3>{dept.department_name}</h3>
                      <span className="badge-chip mono">{dept.department_code}</span>
                    </div>
                    <p className="dean-dept-hod-line">
                      HOD:{' '}
                      {dept.hod ? (
                        <strong>{dept.hod.full_name}</strong>
                      ) : (
                        <span style={{ color: 'var(--muted)' }}>Not assigned</span>
                      )}
                    </p>
                  </div>

                  {dept.at_risk_count > 0 ? (
                    <span className="status-pill is-carryover mono">
                      {dept.at_risk_count} at risk
                    </span>
                  ) : (
                    <span className="status-pill is-passed">Nominal</span>
                  )}
                </div>

                <div className="dean-dept-metrics">
                  <div>
                    <span>Cohorts</span>
                    <strong className="mono">
                      {dept.assigned_classes} / {dept.total_classes}
                    </strong>
                  </div>
                  <div>
                    <span>Lecturers</span>
                    <strong className="mono">
                      {dept.assigned_lecturers} / {dept.lecturer_count}
                    </strong>
                  </div>
                  <div>
                    <span>Students</span>
                    <strong className="mono">{dept.student_count}</strong>
                  </div>
                  <div>
                    <span>Avg CGPA</span>
                    <strong className="mono">
                      {dept.avg_cgpa !== null ? dept.avg_cgpa.toFixed(2) : '—'}
                    </strong>
                  </div>
                </div>

                <div className="dean-dept-actions">
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() =>
                      openDepartmentDrilldown(dept.department_id, 'cohorts')
                    }
                  >
                    <Icon name="layers" size={14} />
                    <span>Inspect department</span>
                  </button>

                  {dept.hod ? (
                    <Link
                      href={`/dashboard/messages?chatWith=${encodeURIComponent(
                        dept.hod.id
                      )}`}
                      className="ghost-button"
                    >
                      <Icon name="message" size={14} />
                      <span>Message HOD</span>
                    </Link>
                  ) : null}

                  {onSelectDepartmentForMeeting ? (
                    <button
                      type="button"
                      className="ghost-button"
                      onClick={() =>
                        onSelectDepartmentForMeeting(dept.department_id)
                      }
                    >
                      <Icon name="calendar" size={14} />
                      <span>Schedule</span>
                    </button>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <AssignmentCoverageModal
        open={coverageOpen}
        onClose={() => setCoverageOpen(false)}
        title={`Faculty cohort & lecturer coverage — ${
          summary.faculty_name || 'Assigned Faculty'
        }`}
        subtitle="Inspect assigned and unassigned 100L–400L level cohorts alongside unassigned lecturers across your faculty."
        initialTab={coverageTab}
        classCoverage={liveCoverage}
        lecturerRoster={liveRoster}
        showDepartmentColumn
      />

      {/* Filterable Faculty Department Drill-Down Modal */}
      {drilldownOpen ? (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dean-drilldown-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDrilldownOpen(false);
          }}
        >
          <div className="card modal-card modal-card-wide">
            <div className="modal-header">
              <div>
                <h2 className="panel-title" id="dean-drilldown-modal-title">
                  {selectedDeptForModal
                    ? `${selectedDeptForModal.department_name} (${selectedDeptForModal.department_code})`
                    : `All faculty departments — ${
                        summary.faculty_name || 'Assigned Faculty'
                      }`}
                </h2>
                <p className="panel-copy">
                  Drill down by department into 100L–400L cohorts, HOD &amp; lecturers,
                  and student standing with direct messaging.
                </p>
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label="Close department drill-down modal"
                onClick={() => setDrilldownOpen(false)}
              >
                <Icon name="x" size={18} />
              </button>
            </div>

            <div className="drilldown-filter-bar">
              <div className="dm-search-wrap" style={{ flex: 1, minWidth: 220 }}>
                <span className="dm-search-icon">
                  <Icon name="search" size={15} />
                </span>
                <input
                  type="text"
                  value={drilldownSearch}
                  onChange={(e) => setDrilldownSearch(e.target.value)}
                  placeholder="Search cohort level, lecturer, HOD, or student matric…"
                  aria-label="Search department drill-down"
                />
              </div>

              <select
                value={drilldownDeptId}
                onChange={(e) => setDrilldownDeptId(e.target.value)}
                aria-label="Filter by faculty department"
                style={{ maxWidth: 280 }}
              >
                <option value="all">
                  All departments ({liveDeptCards.length})
                </option>
                {liveDeptCards.map((d) => (
                  <option key={d.department_id} value={d.department_id}>
                    {d.department_name} ({d.department_code})
                  </option>
                ))}
              </select>
            </div>

            <div className="modal-tabs" role="tablist" aria-label="Department drill-down views">
              <button
                type="button"
                role="tab"
                aria-selected={drilldownTab === 'cohorts'}
                className={drilldownTab === 'cohorts' ? 'active' : ''}
                onClick={() => setDrilldownTab('cohorts')}
              >
                Cohorts 100L–400L ({filteredCohorts.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={drilldownTab === 'staff'}
                className={drilldownTab === 'staff' ? 'active' : ''}
                onClick={() => setDrilldownTab('staff')}
              >
                Lecturers &amp; HOD ({filteredLecturers.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={drilldownTab === 'students'}
                className={drilldownTab === 'students' ? 'active' : ''}
                onClick={() => setDrilldownTab('students')}
              >
                Students &amp; Risk ({filteredStudents.length})
              </button>
            </div>

            {loadingDrilldown ? (
              <div className="dean-risk-skeleton">
                <div className="skeleton-bar" style={{ height: 42 }} />
                <div className="skeleton-bar" style={{ height: 42 }} />
                <div className="skeleton-bar" style={{ height: 42 }} />
              </div>
            ) : drilldownTab === 'cohorts' ? (
              filteredCohorts.length === 0 ? (
                <div className="empty-state">
                  <Icon name="layers" size={22} />
                  <span>No 100L–400L cohorts match this filter.</span>
                </div>
              ) : (
                <div
                  className="results-table-wrap"
                  style={{ maxHeight: '50vh', overflowY: 'auto' }}
                >
                  <table className="results-table dash-compact-table">
                    <thead>
                      <tr>
                        <th>Department</th>
                        <th>Level</th>
                        <th className="num-col">Students</th>
                        <th>Status</th>
                        <th>Assigned Advisor</th>
                        <th>Message</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredCohorts.map((row) => (
                        <tr key={`${row.department_id}-${row.level}`}>
                          <td>
                            <strong>{row.department_name}</strong>{' '}
                            <span className="mono" style={{ color: 'var(--muted)' }}>
                              ({row.department_code})
                            </span>
                          </td>
                          <td className="mono">
                            <strong>{row.level} Level</strong>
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
                              <span style={{ color: 'var(--muted)' }}>
                                Awaiting HOD assignment
                              </span>
                            )}
                          </td>
                          <td>
                            {row.advisor_id ? (
                              <Link
                                href={`/dashboard/messages?chatWith=${encodeURIComponent(
                                  row.advisor_id
                                )}`}
                                className="ghost-button"
                              >
                                <Icon name="message" size={14} />
                                <span>Message</span>
                              </Link>
                            ) : (
                              <span style={{ color: 'var(--muted)' }}>—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            ) : drilldownTab === 'staff' ? (
              <div style={{ display: 'grid', gap: 16 }}>
                {filteredHods.length > 0 ? (
                  <div className="dean-hod-strip">
                    {filteredHods.map((dept) => (
                      <div key={dept.department_id} className="dean-hod-pill">
                        <div>
                          <span className="dean-hod-label">
                            {dept.department_code} HOD
                          </span>
                          <strong>
                            {dept.hod ? dept.hod.full_name : 'Unassigned'}
                          </strong>
                          {dept.hod?.staff_id ? (
                            <span className="mono" style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                              {dept.hod.staff_id}
                            </span>
                          ) : null}
                        </div>
                        {dept.hod ? (
                          <Link
                            href={`/dashboard/messages?chatWith=${encodeURIComponent(
                              dept.hod.id
                            )}`}
                            className="secondary-button"
                          >
                            <Icon name="message" size={14} />
                            <span>Message HOD</span>
                          </Link>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : null}

                {filteredLecturers.length === 0 ? (
                  <div className="empty-state">
                    <Icon name="users" size={22} />
                    <span>No lecturers match this department filter.</span>
                  </div>
                ) : (
                  <div
                    className="results-table-wrap"
                    style={{ maxHeight: '42vh', overflowY: 'auto' }}
                  >
                    <table className="results-table dash-compact-table">
                      <thead>
                        <tr>
                          <th>Lecturer</th>
                          <th>Staff ID</th>
                          <th>Department</th>
                          <th>Assigned Level</th>
                          <th className="num-col">Students</th>
                          <th>Status</th>
                          <th>Message</th>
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
                            <td>{lec.department_name || '—'}</td>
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
                            <td>
                              <Link
                                href={`/dashboard/messages?chatWith=${encodeURIComponent(
                                  lec.id
                                )}`}
                                className="ghost-button"
                              >
                                <Icon name="message" size={14} />
                                <span>Message</span>
                              </Link>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ) : filteredStudents.length === 0 ? (
              <div className="empty-state">
                <Icon name="graduation" size={22} />
                <span>No students match this department filter.</span>
              </div>
            ) : (
              <div
                className="results-table-wrap"
                style={{ maxHeight: '50vh', overflowY: 'auto' }}
              >
                <table className="results-table dash-compact-table">
                  <thead>
                    <tr>
                      <th>Student</th>
                      <th>Matric No</th>
                      <th>Department</th>
                      <th>Level</th>
                      <th className="num-col">CGPA</th>
                      <th>Standing</th>
                      <th>Advisor</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredStudents.map((st) => (
                      <tr key={st.user_id}>
                        <td>
                          {onOpenStudentProfile ? (
                            <button
                              type="button"
                              className="student-name-link"
                              onClick={() => {
                                setDrilldownOpen(false);
                                onOpenStudentProfile(st.user_id);
                              }}
                            >
                              {st.full_name}
                            </button>
                          ) : (
                            <strong>{st.full_name}</strong>
                          )}
                        </td>
                        <td className="mono">{st.matric_no}</td>
                        <td>
                          <span className="mono">{st.department_code}</span>
                        </td>
                        <td className="mono">{st.level}L</td>
                        <td className="mono num-col">
                          <strong>
                            {st.cgpa !== null ? st.cgpa.toFixed(2) : '—'}
                          </strong>
                        </td>
                        <td>
                          <span
                            className={`status-pill ${
                              st.is_at_risk ? 'is-carryover' : 'is-passed'
                            }`}
                          >
                            {st.degree_class}
                          </span>
                        </td>
                        <td>{st.advisor_name || 'Unassigned'}</td>
                        <td>
                          <div className="table-inline-actions">
                            {onOpenStudentProfile ? (
                              <button
                                type="button"
                                className="ghost-button"
                                onClick={() => {
                                  setDrilldownOpen(false);
                                  onOpenStudentProfile(st.user_id);
                                }}
                              >
                                <Icon name="user" size={14} />
                                <span>Profile</span>
                              </button>
                            ) : null}
                            <Link
                              href={`/dashboard/messages?chatWith=${encodeURIComponent(
                                st.user_id
                              )}`}
                              className="ghost-button"
                            >
                              <Icon name="message" size={14} />
                              <span>Message</span>
                            </Link>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="modal-footer-actions" style={{ marginTop: 16 }}>
              <button
                type="button"
                className="ghost-button"
                onClick={() => setDrilldownOpen(false)}
              >
                Close
              </button>
              {selectedDeptForModal && onSelectDepartmentForMeeting ? (
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => {
                    setDrilldownOpen(false);
                    onSelectDepartmentForMeeting(selectedDeptForModal.department_id);
                  }}
                >
                  <Icon name="calendar" size={14} />
                  <span>
                    Schedule meeting for {selectedDeptForModal.department_code}
                  </span>
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {riskModalOpen ? (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dean-risk-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setRiskModalOpen(false);
          }}
        >
          <div className="card modal-card modal-card-wide">
            <div className="modal-header">
              <div>
                <h2 className="panel-title" id="dean-risk-modal-title">
                  Departments at CGPA / GPA risk —{' '}
                  {summary.faculty_name || 'Assigned Faculty'}
                </h2>
                <p className="panel-copy">
                  Departments where at least one student is below 2.40 CGPA or the
                  departmental average is below 2.40.
                </p>
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label="Close CGPA risk modal"
                onClick={() => setRiskModalOpen(false)}
              >
                <Icon name="x" size={18} />
              </button>
            </div>

            {riskError ? (
              <div className="notice error" role="alert">
                <Icon name="alert" size={16} />
                <span>{riskError}</span>
              </div>
            ) : null}

            {loadingRisk && riskRows.length === 0 ? (
              <div className="dean-risk-skeleton">
                <div className="skeleton-bar" style={{ height: 42 }} />
                <div className="skeleton-bar" style={{ height: 42 }} />
              </div>
            ) : riskRows.length === 0 ? (
              <div className="empty-state">
                <Icon name="checkCircle" size={22} />
                <span>
                  No departments in {summary.faculty_name || 'your faculty'} are
                  currently flagged at CGPA/GPA risk.
                </span>
              </div>
            ) : (
              <div className="results-table-wrap">
                <table className="results-table dash-compact-table">
                  <thead>
                    <tr>
                      <th>Department</th>
                      <th className="num-col">Avg CGPA</th>
                      <th className="num-col">At-Risk Students</th>
                      <th className="num-col">Lowest CGPA</th>
                      <th className="num-col">Carryovers</th>
                      <th>Risk Flag</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {riskRows.map((dept) => (
                      <tr key={dept.department_id}>
                        <td>
                          <strong>{dept.department_name}</strong>{' '}
                          <span className="mono" style={{ color: 'var(--muted)' }}>
                            ({dept.department_code})
                          </span>
                        </td>
                        <td className="mono num-col">
                          <strong>
                            {dept.avg_cgpa !== null ? dept.avg_cgpa.toFixed(2) : '—'}
                          </strong>
                        </td>
                        <td className="mono num-col">
                          <span className="status-pill is-carryover">
                            {dept.at_risk_count} / {dept.student_count}
                          </span>
                        </td>
                        <td className="mono num-col">
                          {dept.lowest_cgpa !== null
                            ? dept.lowest_cgpa.toFixed(2)
                            : '—'}
                        </td>
                        <td className="mono num-col">{dept.carryover_total}</td>
                        <td style={{ fontSize: 12, color: 'var(--muted)' }}>
                          {dept.risk_reasons.join(' · ')}
                        </td>
                        <td>
                          <div className="table-inline-actions">
                            <button
                              type="button"
                              className="ghost-button"
                              onClick={() => {
                                setRiskModalOpen(false);
                                openDepartmentDrilldown(dept.department_id, 'students');
                              }}
                            >
                              <Icon name="users" size={14} />
                              <span>Students</span>
                            </button>
                            {onSelectDepartmentForMeeting ? (
                              <button
                                type="button"
                                className="secondary-button"
                                onClick={() => {
                                  setRiskModalOpen(false);
                                  onSelectDepartmentForMeeting(dept.department_id);
                                }}
                              >
                                <Icon name="calendar" size={14} />
                                <span>Schedule dept</span>
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="meeting-form-actions" style={{ marginTop: 14 }}>
              <button
                type="button"
                className="ghost-button"
                onClick={() => setRiskModalOpen(false)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
