'use client';

import { useMemo, useState } from 'react';
import type {
  AdviserRemark,
  CohortStudentResultSummary,
  Profile,
  ResultCourseRow,
  ResultScanLog,
  SemesterBreakdown,
  StudentAcademicOverview,
} from '@/lib/types';
import { Icon } from './icons';
import { OcrUploader } from './ocr-uploader';

function SemesterCourseTable({
  courses,
}: {
  courses: ResultCourseRow[];
}) {
  return (
    <div className="results-table-wrap">
      <table className="results-table">
        <thead>
          <tr>
            <th>Course Code</th>
            <th>Course Title</th>
            <th>Units</th>
            <th>Score</th>
            <th>Grade</th>
            <th>Grade Point</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {courses.map((course) => (
            <tr key={course.id}>
              <td className="mono">
                <strong>{course.course_code}</strong>
              </td>
              <td>{course.course_title}</td>
              <td className="mono">{course.units}</td>
              <td className="mono">{course.score}</td>
              <td>
                <span className={`grade-badge grade-${course.grade}`}>
                  {course.grade}
                </span>
              </td>
              <td className="mono">{course.grade_point.toFixed(1)}</td>
              <td>
                <span
                  className={`status-pill ${course.passed ? 'is-passed' : 'is-carryover'}`}
                >
                  {course.passed ? 'Passed' : 'Carryover'}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SemesterBlock({ sem }: { sem: SemesterBreakdown }) {
  return (
    <article className="card panel semester-card">
      <div className="panel-header">
        <div className="panel-title-wrap">
          <div className="panel-icon">
            <Icon name="calendar" size={18} />
          </div>
          <div>
            <h3 className="panel-title">{sem.label}</h3>
            <p className="panel-copy">
              {sem.courses_passed} passed · {sem.carryovers} carryover
              {sem.carryovers === 1 ? '' : 's'} · {sem.passed_units}/
              {sem.total_units} credits earned
            </p>
          </div>
        </div>
        <span className="badge-chip mono">GPA {sem.gpa.toFixed(2)}</span>
      </div>

      <SemesterCourseTable courses={sem.courses} />
    </article>
  );
}

export function ResultsView({
  profile,
  initialOverview,
  initialCohortResults,
  initialScans = [],
  initialRemarks = [],
}: {
  profile: Profile;
  initialOverview: StudentAcademicOverview | null;
  initialCohortResults: CohortStudentResultSummary[];
  initialScans?: ResultScanLog[];
  initialRemarks?: AdviserRemark[];
}) {
  const [overview, setOverview] = useState<StudentAcademicOverview | null>(
    initialOverview
  );
  const [recentScans, setRecentScans] = useState<ResultScanLog[]>(initialScans);
  const [search, setSearch] = useState('');
  const [expandedMatric, setExpandedMatric] = useState<string | null>(
    initialCohortResults[0]?.matric_no ?? null
  );

  const filteredCohort = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return initialCohortResults;
    return initialCohortResults.filter(
      (s) =>
        s.full_name.toLowerCase().includes(q) ||
        s.matric_no.toLowerCase().includes(q) ||
        s.programme.toLowerCase().includes(q)
    );
  }, [initialCohortResults, search]);

  if (profile.role === 'student') {
    const ov = overview;
    return (
      <main className="page results-page">
        <header className="dash-header">
          <div className="dash-title-group">
            <span className="eyebrow">
              <Icon name="fileText" size={13} />
              <span>ACADEMIC TRANSCRIPT &amp; VERIFICATION</span>
            </span>
            <h1 className="dash-title">Academic results</h1>
            <p className="dash-subtitle">
              Courses passed, carryovers, per-semester GPA breakdowns, and PDF
              result slip validation.
            </p>
          </div>
        </header>

        <section
          className="results-summary-grid"
          aria-label="Academic results summary"
        >
          <article className="card metric-card">
            <div className="metric-top">
              <span className="metric-label">Courses Passed</span>
              <span className="metric-icon">
                <Icon name="checkCircle" size={17} />
              </span>
            </div>
            <strong className="metric-value">{ov?.courses_passed ?? 0}</strong>
            <span className="metric-note">Cleared modules on transcript</span>
          </article>

          <article className="card metric-card">
            <div className="metric-top">
              <span className="metric-label">Carryovers</span>
              <span className="metric-icon">
                <Icon name="alert" size={17} />
              </span>
            </div>
            <strong className="metric-value">{ov?.carryover_count ?? 0}</strong>
            <span className="metric-note">Courses requiring retake</span>
          </article>

          <article className="card metric-card">
            <div className="metric-top">
              <span className="metric-label">CGPA</span>
              <span className="metric-icon">
                <Icon name="award" size={17} />
              </span>
            </div>
            <strong className="metric-value">
              {ov?.cgpa !== null && ov?.cgpa !== undefined
                ? ov.cgpa.toFixed(2)
                : '—'}
            </strong>
            <span className="metric-note">5.00 cumulative scale</span>
          </article>

          <article className="card metric-card">
            <div className="metric-top">
              <span className="metric-label">Credits Earned</span>
              <span className="metric-icon">
                <Icon name="book" size={17} />
              </span>
            </div>
            <strong className="metric-value">
              {ov?.credits_earned ?? 0} / {ov?.credits_required ?? 120}
            </strong>
            <span className="metric-note">Earned vs. required units</span>
          </article>
        </section>

        <div className="results-stack">
          {ov && ov.semesters.length > 0 && ov.trend_label !== 'Awaiting history' ? (
            <section
              className={`risk-alert-banner ${
                ov.trend_severity === 'danger'
                  ? 'is-danger'
                  : ov.trend_severity === 'warning'
                    ? 'is-warning'
                    : ov.trend_severity === 'brand'
                      ? 'is-nominal'
                      : ''
              }`}
              style={{ marginTop: 0 }}
              role="status"
            >
              <div className="risk-alert-content">
                <div
                  className={`risk-alert-icon ${
                    ov.trend_severity === 'brand'
                      ? 'is-brand'
                      : ov.trend_severity === 'warning'
                        ? 'is-warning'
                        : ''
                  }`}
                >
                  <Icon
                    name={
                      ov.trend_severity === 'danger' || ov.trend_severity === 'warning'
                        ? 'trendingDown'
                        : 'trendingUp'
                    }
                    size={20}
                  />
                </div>
                <div>
                  <h2>Academic trajectory: {ov.trend_label}</h2>
                  <p>{ov.trend_summary}</p>
                </div>
              </div>
            </section>
          ) : null}

          <OcrUploader
            matricNo={profile.matric_no ?? ''}
            onSubmitted={(updated) => setOverview(updated)}
            onScansUpdated={(scans) => setRecentScans(scans)}
          />

          {initialRemarks.length > 0 ? (
            <section className="card panel" id="remarks" aria-labelledby="results-remarks-heading">
              <div className="panel-header">
                <div className="panel-title-wrap">
                  <div className="panel-icon">
                    <Icon name="book" size={18} />
                  </div>
                  <div>
                    <h2 className="panel-title" id="results-remarks-heading">
                      Adviser remarks &amp; recommendations
                    </h2>
                    <p className="panel-copy">
                      Notes and academic interventions logged by your advising team.
                    </p>
                  </div>
                </div>
                <span className="badge-chip mono">{initialRemarks.length} remark(s)</span>
              </div>
              <div className="remarks-list">
                {initialRemarks.slice(0, 5).map((r) => (
                  <div key={r.id} className="remark-card">
                    <div className="meeting-card-top">
                      <div>
                        <strong>{r.intervention_type.replace(/_/g, ' ')}</strong>
                        <div className="complaint-meta-line">
                          <span>By {r.author_name}</span>
                          {r.session ? (
                            <span className="mono">
                              {r.session}
                              {r.semester ? ` · Sem ${r.semester}` : ''}
                            </span>
                          ) : null}
                        </div>
                      </div>
                      <time
                        dateTime={r.created_at}
                        style={{ fontSize: 11.5, color: 'var(--muted)', whiteSpace: 'nowrap' }}
                      >
                        {new Date(r.created_at).toLocaleDateString()}
                      </time>
                    </div>
                    <p className="meeting-agenda">{r.remark}</p>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {recentScans.length > 0 ? (
            <section className="card panel" aria-labelledby="scan-history-heading">
              <div className="panel-header">
                <div className="panel-title-wrap">
                  <div className="panel-icon">
                    <Icon name="shield" size={18} />
                  </div>
                  <div>
                    <h2 className="panel-title" id="scan-history-heading">
                      PDF scan &amp; validation log
                    </h2>
                    <p className="panel-copy">
                      Audit trail of uploaded PDF slips, matriculation checks,
                      detected faults, and advisor notifications.
                    </p>
                  </div>
                </div>
                <span className="badge-chip">{recentScans.length} scan(s)</span>
              </div>

              <div className="results-table-wrap">
                <table className="results-table dash-compact-table">
                  <thead>
                    <tr>
                      <th>Document</th>
                      <th>Extracted Matric</th>
                      <th>Status</th>
                      <th className="num-col">GPA</th>
                      <th>Validation Flags</th>
                      <th>Alerts Sent</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentScans.map((scan) => (
                      <tr key={scan.id}>
                        <td>
                          <strong>{scan.document_name}</strong>
                          <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                            {new Date(scan.created_at).toLocaleString()}
                          </div>
                        </td>
                        <td className="mono">{scan.extracted_matric_no || '—'}</td>
                        <td>
                          <span
                            className={`status-pill ${
                              scan.validation_status === 'verified'
                                ? 'is-passed'
                                : 'is-carryover'
                            }`}
                          >
                            {scan.validation_status.replace(/_/g, ' ')}
                          </span>
                        </td>
                        <td className="mono num-col">
                          {scan.computed_gpa !== null
                            ? scan.computed_gpa.toFixed(2)
                            : '—'}
                        </td>
                        <td style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                          {scan.anomalies.length > 0
                            ? scan.anomalies.join(' · ')
                            : 'No anomalies'}
                        </td>
                        <td>
                          {scan.notifications_dispatched
                            ? 'Student + Advisor'
                            : 'None'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}

          {ov && ov.carryover_courses.length > 0 ? (
            <section className="card panel" aria-labelledby="carryovers-heading">
              <div className="panel-header">
                <div className="panel-title-wrap">
                  <div className="panel-icon">
                    <Icon name="alert" size={18} />
                  </div>
                  <div>
                    <h2 className="panel-title" id="carryovers-heading">
                      Outstanding carryovers
                    </h2>
                    <p className="panel-copy">
                      Courses graded F that should be prioritized in upcoming
                      semester registration.
                    </p>
                  </div>
                </div>
                <span className="badge-chip">
                  {ov.carryover_courses.length} course
                  {ov.carryover_courses.length === 1 ? '' : 's'}
                </span>
              </div>

              <SemesterCourseTable courses={ov.carryover_courses} />
            </section>
          ) : null}

          <section aria-labelledby="semesters-heading" className="results-stack">
            <div className="section-bar">
              <h2 className="panel-title" id="semesters-heading">
                Per-semester breakdowns
              </h2>
              <span className="badge-chip">
                {ov?.semesters.length ?? 0} semester
                {(ov?.semesters.length ?? 0) === 1 ? '' : 's'}
              </span>
            </div>

            {!ov || ov.semesters.length === 0 ? (
              <div className="card panel">
                <div className="empty-state">
                  <Icon name="fileText" size={22} />
                  <span>
                    No graded course records yet. Scan and submit your verified
                    result slip above to generate your per-semester table.
                  </span>
                </div>
              </div>
            ) : (
              ov.semesters.map((sem) => <SemesterBlock key={sem.key} sem={sem} />)
            )}
          </section>
        </div>
      </main>
    );
  }

  // Staff view (Level Advisor, HOD, Dean)
  const totalPassed = initialCohortResults.reduce(
    (sum, s) => sum + s.courses_passed,
    0
  );
  const totalCarryovers = initialCohortResults.reduce(
    (sum, s) => sum + s.carryovers,
    0
  );
  const gradedStudents = initialCohortResults.filter((s) => s.cgpa !== null);
  const avgCgpa =
    gradedStudents.length > 0
      ? (
          gradedStudents.reduce((sum, s) => sum + (s.cgpa ?? 0), 0) /
          gradedStudents.length
        ).toFixed(2)
      : '—';

  return (
    <main className="page results-page">
      <header className="dash-header">
        <div className="dash-title-group">
          <span className="eyebrow">
            <Icon name="fileText" size={13} />
            <span>SCOPED ACADEMIC RECORDS</span>
          </span>
          <h1 className="dash-title">Cohort &amp; student results</h1>
          <p className="dash-subtitle">
            Inspect verified per-semester transcripts, courses passed, and
            carryover indicators within your academic scope.
          </p>
        </div>
      </header>

      <section
        className="results-summary-grid"
        aria-label="Scoped cohort result metrics"
      >
        <article className="card metric-card">
          <div className="metric-top">
            <span className="metric-label">Students in Scope</span>
            <span className="metric-icon">
              <Icon name="users" size={17} />
            </span>
          </div>
          <strong className="metric-value">{initialCohortResults.length}</strong>
          <span className="metric-note">Assigned academic records</span>
        </article>

        <article className="card metric-card">
          <div className="metric-top">
            <span className="metric-label">Courses Passed</span>
            <span className="metric-icon">
              <Icon name="checkCircle" size={17} />
            </span>
          </div>
          <strong className="metric-value">{totalPassed}</strong>
          <span className="metric-note">Across scoped students</span>
        </article>

        <article className="card metric-card">
          <div className="metric-top">
            <span className="metric-label">Total Carryovers</span>
            <span className="metric-icon">
              <Icon name="alert" size={17} />
            </span>
          </div>
          <strong className="metric-value">{totalCarryovers}</strong>
          <span className="metric-note">Flagged modules</span>
        </article>

        <article className="card metric-card">
          <div className="metric-top">
            <span className="metric-label">Average CGPA</span>
            <span className="metric-icon">
              <Icon name="award" size={17} />
            </span>
          </div>
          <strong className="metric-value">{avgCgpa}</strong>
          <span className="metric-note">5.00 cumulative scale</span>
        </article>
      </section>

      <section className="card panel" style={{ marginTop: 20 }}>
        <div className="panel-header">
          <div className="panel-title-wrap">
            <div className="panel-icon">
              <Icon name="graduation" size={18} />
            </div>
            <div>
              <h2 className="panel-title">Student results register</h2>
              <p className="panel-copy">
                Select any student row to inspect their per-semester course
                breakdown.
              </p>
            </div>
          </div>

          <div className="dm-search-wrap" style={{ minWidth: 240 }}>
            <span className="dm-search-icon">
              <Icon name="search" size={15} />
            </span>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter by name or matric…"
              aria-label="Filter student results"
            />
          </div>
        </div>

        {filteredCohort.length === 0 ? (
          <div className="empty-state">
            <Icon name="users" size={22} />
            <span>No student academic records found within your scope.</span>
          </div>
        ) : (
          <div className="results-table-wrap">
            <table className="results-table">
              <thead>
                <tr>
                  <th>Matric No.</th>
                  <th>Student Name</th>
                  <th>Level</th>
                  <th>Courses Passed</th>
                  <th>Carryovers</th>
                  <th>Credits</th>
                  <th>CGPA</th>
                  <th>Trend</th>
                  <th>Transcript</th>
                </tr>
              </thead>
              <tbody>
                {filteredCohort.map((student) => {
                  const isOpen = expandedMatric === student.matric_no;
                  return (
                    <tr key={student.matric_no}>
                      <td className="mono">
                        <strong>{student.matric_no}</strong>
                      </td>
                      <td>{student.full_name}</td>
                      <td>{student.level} Level</td>
                      <td className="mono">{student.courses_passed}</td>
                      <td>
                        <span
                          className={`status-pill ${student.carryovers > 0 ? 'is-carryover' : 'is-passed'}`}
                        >
                          {student.carryovers}
                        </span>
                      </td>
                      <td className="mono">
                        {student.credits_earned} / {student.credits_required}
                      </td>
                      <td className="mono">
                        <strong>
                          {student.cgpa !== null ? student.cgpa.toFixed(2) : '—'}
                        </strong>
                      </td>
                      <td>
                        <span
                          className={`trend-chip tone-${student.trend_severity}`}
                          title={student.trend_summary}
                        >
                          {student.trend_label}
                        </span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="ghost-button"
                          onClick={() =>
                            setExpandedMatric(isOpen ? null : student.matric_no)
                          }
                        >
                          {isOpen ? 'Hide' : 'View'}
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

      {expandedMatric ? (
        <div className="results-stack" style={{ marginTop: 20 }}>
          {(() => {
            const target = filteredCohort.find(
              (s) => s.matric_no === expandedMatric
            );
            if (!target) return null;
            return (
              <>
                <div className="section-bar">
                  <h2 className="panel-title">
                    {target.full_name} ({target.matric_no}) — Per-Semester Breakdown
                  </h2>
                  <span className="badge-chip">
                    {target.semesters.length} semester
                    {target.semesters.length === 1 ? '' : 's'}
                  </span>
                </div>
                {target.semesters.length === 0 ? (
                  <div className="card panel">
                    <div className="empty-state">
                      <Icon name="fileText" size={20} />
                      <span>
                        This student has not submitted graded course records yet.
                      </span>
                    </div>
                  </div>
                ) : (
                  target.semesters.map((sem) => (
                    <SemesterBlock key={`${target.matric_no}-${sem.key}`} sem={sem} />
                  ))
                )}
              </>
            );
          })()}
        </div>
      ) : null}
    </main>
  );
}
