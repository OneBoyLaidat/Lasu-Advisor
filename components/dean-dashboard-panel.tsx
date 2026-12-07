'use client';

import { useState } from 'react';
import type {
  CoverageClassRow,
  CoverageLecturerRow,
  DeanDashboardSummary,
  DeanDepartmentRiskRow,
} from '@/lib/types';
import {
  AssignmentCoverageModal,
  type CoverageModalTab,
} from './assignment-coverage-modal';
import { Icon } from './icons';

export function DeanDashboardPanel({
  summary,
  initialRiskBreakdown,
  classCoverage = [],
  lecturerRoster = [],
  onSelectDepartmentForMeeting,
}: {
  summary: DeanDashboardSummary;
  initialRiskBreakdown: DeanDepartmentRiskRow[];
  classCoverage?: CoverageClassRow[];
  lecturerRoster?: CoverageLecturerRow[];
  onSelectDepartmentForMeeting?: (departmentId: string) => void;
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

  function openCoverage(tab: CoverageModalTab) {
    setCoverageTab(tab);
    setCoverageOpen(true);
    fetch('/api/dean/dashboard-summary', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            classCoverage?: CoverageClassRow[];
            lecturerRoster?: CoverageLecturerRow[];
          } | null
        ) => {
          if (data?.classCoverage) setLiveCoverage(data.classCoverage);
          if (data?.lecturerRoster) setLiveRoster(data.lecturerRoster);
        }
      )
      .catch(() => {
        // Keep initial SSR coverage data on transient error
      });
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
            100L–500L cohorts with advisor · Click to inspect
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

      <AssignmentCoverageModal
        open={coverageOpen}
        onClose={() => setCoverageOpen(false)}
        title={`Faculty cohort & lecturer coverage — ${
          summary.faculty_name || 'Assigned Faculty'
        }`}
        subtitle="Inspect assigned and unassigned 100L–500L level cohorts alongside unassigned lecturers across your faculty."
        initialTab={coverageTab}
        classCoverage={liveCoverage}
        lecturerRoster={liveRoster}
        showDepartmentColumn
      />

      {riskModalOpen ? (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dean-risk-modal-title"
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
