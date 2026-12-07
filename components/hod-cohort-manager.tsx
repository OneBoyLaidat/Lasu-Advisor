'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CohortAdvisorOption,
  CohortLevelRow,
  CoverageClassRow,
  CoverageLecturerRow,
  HodLecturerPerformanceRow,
} from '@/lib/types';
import {
  AssignmentCoverageModal,
  type CoverageModalTab,
} from './assignment-coverage-modal';
import { Icon } from './icons';

export function HodCohortManager({
  departmentName,
  initialLevels,
  initialAdvisors,
  initialClassCoverage,
  initialLecturerRoster,
  initialLecturerPerformance = [],
  onCohortUpdated,
}: {
  departmentName: string | null;
  initialLevels?: CohortLevelRow[];
  initialAdvisors?: CohortAdvisorOption[];
  initialClassCoverage?: CoverageClassRow[];
  initialLecturerRoster?: CoverageLecturerRow[];
  initialLecturerPerformance?: HodLecturerPerformanceRow[];
  onCohortUpdated?: () => void;
}) {
  const [levels, setLevels] = useState<CohortLevelRow[]>(initialLevels ?? []);
  const [advisors, setAdvisors] = useState<CohortAdvisorOption[]>(
    initialAdvisors ?? []
  );
  const [selectedLevel, setSelectedLevel] = useState<number>(
    initialLevels?.find((l) => l.student_count > 0)?.level ??
      initialLevels?.[0]?.level ??
      100
  );
  const [newAdvisorStaffId, setNewAdvisorStaffId] = useState<string>(
    initialAdvisors?.[0]?.staff_id ?? ''
  );
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(!initialLevels);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [coverageOpen, setCoverageOpen] = useState(false);
  const [coverageTab, setCoverageTab] =
    useState<CoverageModalTab>('unassigned_levels');

  const formRef = useRef<HTMLFormElement | null>(null);

  const loadCohorts = useCallback(async () => {
    try {
      const res = await fetch('/api/advisers/reassign', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as {
        levels?: CohortLevelRow[];
        advisors?: CohortAdvisorOption[];
      };
      const nextLevels = data.levels ?? [];
      const nextAdvisors = data.advisors ?? [];
      setLevels(nextLevels);
      setAdvisors(nextAdvisors);
      if (nextLevels.length > 0) {
        setSelectedLevel((prev) =>
          nextLevels.some((l) => l.level === prev)
            ? prev
            : nextLevels.find((l) => l.student_count > 0)?.level ?? nextLevels[0].level
        );
      }
      if (nextAdvisors.length > 0) {
        setNewAdvisorStaffId((prev) =>
          nextAdvisors.some((a) => a.staff_id === prev) ? prev : nextAdvisors[0].staff_id
        );
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!initialLevels) {
      loadCohorts();
    }
  }, [initialLevels, loadCohorts]);

  const cappedLevels = useMemo(
    () => levels.filter((row) => row.level >= 100 && row.level <= 400),
    [levels]
  );

  // Derive live coverage dynamically from levels & advisors so modal/cards update instantly on reassignment
  const liveClassCoverage = useMemo<CoverageClassRow[]>(() => {
    if (cappedLevels.length === 0 && initialClassCoverage) {
      return initialClassCoverage.filter((c) => c.level >= 100 && c.level <= 400);
    }
    return cappedLevels.map((row) => ({
      department_id: initialClassCoverage?.[0]?.department_id ?? 'dept',
      department_name: departmentName ?? 'Department',
      department_code: initialClassCoverage?.[0]?.department_code ?? 'DEPT',
      level: row.level,
      student_count: row.student_count,
      assigned: Boolean(row.current_advisor_id),
      advisor_id: row.current_advisor_id,
      advisor_name: row.current_advisor_name,
      advisor_staff_id: row.current_advisor_staff_id,
    }));
  }, [cappedLevels, initialClassCoverage, departmentName]);

  const liveLecturerRoster = useMemo<CoverageLecturerRow[]>(() => {
    if (advisors.length === 0 && initialLecturerRoster) return initialLecturerRoster;
    return advisors
      .filter((a) => a.role === 'lecturer')
      .map((a) => ({
        id: a.id,
        full_name: a.full_name,
        staff_id: a.staff_id,
        email: a.email,
        department_id: initialLecturerRoster?.[0]?.department_id ?? null,
        department_name: departmentName ?? a.department,
        assigned_levels: a.assigned_levels.filter((lvl) => lvl <= 400),
        assigned_students: a.assigned_students,
        is_assigned: a.assigned_levels.some((lvl) => lvl <= 400),
      }));
  }, [advisors, initialLecturerRoster, departmentName]);

  const assignedLevelsCount = liveClassCoverage.filter((c) => c.assigned).length;
  const unassignedLevelsCount = liveClassCoverage.filter((c) => !c.assigned).length;
  const unassignedLecturersCount = liveLecturerRoster.filter(
    (l) => !l.is_assigned
  ).length;

  const activeCohort = cappedLevels.find((l) => l.level === selectedLevel);

  const selectedAdvisorObj = advisors.find((a) => a.staff_id === newAdvisorStaffId) ?? null;
  const selectedAdvisorConflictLevel =
    selectedAdvisorObj?.assigned_levels.find((lvl) => lvl !== selectedLevel) ?? null;

  async function handleAssignCohort(e: React.FormEvent) {
    e.preventDefault();
    if (!newAdvisorStaffId || busy) return;
    if (selectedAdvisorConflictLevel !== null) {
      setStatus({
        type: 'error',
        text: `${selectedAdvisorObj?.full_name} is already assigned to ${selectedAdvisorConflictLevel} Level. Unassign them from ${selectedAdvisorConflictLevel} Level first.`,
      });
      return;
    }

    setBusy(true);
    setStatus(null);

    try {
      const res = await fetch('/api/advisers/reassign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'assign',
          level: selectedLevel,
          newAdvisorStaffId,
          reason: reason.trim() || undefined,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        reassignedCount?: number;
        newAdvisorName?: string;
        levels?: CohortLevelRow[];
        advisors?: CohortAdvisorOption[];
      };

      if (!res.ok) {
        setStatus({
          type: 'error',
          text: data.error || 'Unable to assign cohort level advisor.',
        });
        return;
      }

      if (data.levels) setLevels(data.levels);
      if (data.advisors) setAdvisors(data.advisors);
      setReason('');
      setStatus({
        type: 'success',
        text: `${data.newAdvisorName} is now assigned to the entire ${selectedLevel} Level cohort (${
          data.reassignedCount ?? 0
        } student(s) linked and notified).`,
      });
      onCohortUpdated?.();
    } finally {
      setBusy(false);
    }
  }

  async function handleUnassignCohort(targetLevel: number) {
    if (busy) return;
    setBusy(true);
    setStatus(null);

    try {
      const res = await fetch('/api/advisers/reassign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'unassign',
          level: targetLevel,
          reason: reason.trim() || `Unassigned ${targetLevel} Level advisor`,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        unassignedCount?: number;
        previousAdvisorName?: string | null;
        levels?: CohortLevelRow[];
        advisors?: CohortAdvisorOption[];
      };

      if (!res.ok) {
        setStatus({
          type: 'error',
          text: data.error || 'Unable to unassign cohort level advisor.',
        });
        return;
      }

      if (data.levels) setLevels(data.levels);
      if (data.advisors) setAdvisors(data.advisors);
      setReason('');
      setStatus({
        type: 'success',
        text: data.previousAdvisorName
          ? `${data.previousAdvisorName} was unassigned from ${targetLevel} Level (${
              data.unassignedCount ?? 0
            } student(s) updated and archived chats preserved).`
          : `${targetLevel} Level cohort is now unassigned.`,
      });
      onCohortUpdated?.();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <section
        className="card panel profile-span-full"
        aria-labelledby="hod-cohort-heading"
      >
        <div className="panel-header">
          <div className="panel-title-wrap">
            <div className="panel-icon">
              <Icon name="users" size={19} />
            </div>
            <div>
              <h2 className="panel-title" id="hod-cohort-heading">
                Department cohort advisor assignment
              </h2>
              <p className="panel-copy">
                Assign or reassign a level advisor for an entire level cohort across{' '}
                {departmentName || 'your department'}. Every student in that level
                is assigned together, previous chats move to Archived, and both
                parties are notified.
              </p>
            </div>
          </div>
          <span className="badge-chip">HOD Exclusive</span>
        </div>

        {loading ? (
          <div className="empty-state">
            <span>Loading departmental cohorts…</span>
          </div>
        ) : (
          <>
            <div className="coverage-summary-row" role="group" aria-label="Department advising coverage">
              <button
                type="button"
                className="coverage-trigger-pill"
                onClick={() => {
                  setCoverageTab('assigned_levels');
                  setCoverageOpen(true);
                }}
              >
                <span className="coverage-pill-label">Assigned Levels</span>
                <strong className="mono">{assignedLevelsCount}</strong>
                <span className="coverage-pill-note">Inspect cohorts</span>
              </button>

              <button
                type="button"
                className={`coverage-trigger-pill ${
                  unassignedLevelsCount > 0 ? 'is-warning' : ''
                }`}
                onClick={() => {
                  setCoverageTab('unassigned_levels');
                  setCoverageOpen(true);
                }}
              >
                <span className="coverage-pill-label">Unassigned Levels</span>
                <strong className="mono">{unassignedLevelsCount}</strong>
                <span className="coverage-pill-note">Inspect unassigned levels</span>
              </button>

              <button
                type="button"
                className={`coverage-trigger-pill ${
                  unassignedLecturersCount > 0 ? 'is-warning' : ''
                }`}
                onClick={() => {
                  setCoverageTab('unassigned_lecturers');
                  setCoverageOpen(true);
                }}
              >
                <span className="coverage-pill-label">Unassigned Lecturers</span>
                <strong className="mono">{unassignedLecturersCount}</strong>
                <span className="coverage-pill-note">Inspect available lecturers</span>
              </button>
            </div>

            <div className="results-table-wrap" style={{ marginBottom: 18 }}>
              <table className="results-table dash-compact-table">
                <thead>
                  <tr>
                    <th>Cohort Level</th>
                    <th>Admission Sessions</th>
                    <th className="num-col">Students</th>
                    <th>Assigned Level Advisor</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {cappedLevels.map((row) => (
                    <tr key={row.level}>
                      <td>
                        <strong>{row.level} Level</strong>
                      </td>
                      <td className="mono">
                        {row.admission_sessions.length > 0
                          ? row.admission_sessions.join(', ')
                          : '—'}
                      </td>
                      <td className="mono num-col">{row.student_count}</td>
                      <td>
                        {row.current_advisor_name ? (
                          <span>
                            <strong>{row.current_advisor_name}</strong>{' '}
                            <span className="mono" style={{ color: 'var(--muted)' }}>
                              ({row.current_advisor_staff_id})
                            </span>
                          </span>
                        ) : (
                          <span className="status-pill is-carryover">Unassigned</span>
                        )}
                      </td>
                      <td>
                        <div className="table-inline-actions">
                          <button
                            type="button"
                            className={
                              selectedLevel === row.level ? 'secondary-button' : 'ghost-button'
                            }
                            onClick={() => {
                              setSelectedLevel(row.level);
                              if (row.current_advisor_staff_id) {
                                setNewAdvisorStaffId(row.current_advisor_staff_id);
                              }
                              setStatus(null);
                            }}
                          >
                            {row.current_advisor_name ? 'Reassign' : 'Assign'}
                          </button>
                          {row.current_advisor_name ? (
                            <button
                              type="button"
                              className="ghost-button"
                              disabled={busy}
                              onClick={() => handleUnassignCohort(row.level)}
                            >
                              Unassign
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <form ref={formRef} className="message-form" onSubmit={handleAssignCohort}>
              <div className="form-grid-2">
                <div className="field">
                  <label htmlFor="hod-cohort-level">Level cohort (100L–400L)</label>
                  <select
                    id="hod-cohort-level"
                    value={selectedLevel}
                    onChange={(e) =>
                      setSelectedLevel(Number.parseInt(e.target.value, 10))
                    }
                  >
                    {cappedLevels.map((row) => (
                      <option key={row.level} value={row.level}>
                        {row.level} Level · {row.student_count} student
                        {row.student_count === 1 ? '' : 's'}
                        {row.current_advisor_name
                          ? ` (Current: ${row.current_advisor_name})`
                          : ' (Unassigned)'}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <div className="field-header">
                    <label htmlFor="hod-cohort-advisor">Assign lecturer / advisor</label>
                    <span className="field-hint">Max 1 active level per lecturer</span>
                  </div>
                  <select
                    id="hod-cohort-advisor"
                    value={newAdvisorStaffId}
                    onChange={(e) => setNewAdvisorStaffId(e.target.value)}
                    disabled={advisors.length === 0}
                  >
                    {advisors.length === 0 ? (
                      <option value="">No departmental lecturers available</option>
                    ) : (
                      advisors.map((a) => {
                        const otherLevel = a.assigned_levels.find(
                          (lvl) => lvl !== selectedLevel
                        );
                        return (
                          <option
                            key={a.staff_id}
                            value={a.staff_id}
                            disabled={otherLevel !== undefined}
                          >
                            {a.full_name} ({a.staff_id}) ·{' '}
                            {otherLevel !== undefined
                              ? `Advising ${otherLevel}L — unassign first`
                              : a.assigned_levels.includes(selectedLevel)
                                ? `Currently advising ${selectedLevel}L`
                                : 'Available (0 active cohorts)'}
                          </option>
                        );
                      })
                    )}
                  </select>
                </div>
              </div>

              <div className="field">
                <label htmlFor="hod-cohort-reason">Assignment note (optional)</label>
                <input
                  id="hod-cohort-reason"
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g. 2026/2027 Departmental Level Advisor allocation"
                />
              </div>

              <div className="card-actions">
                <button
                  type="submit"
                  className="primary-button"
                  disabled={
                    busy ||
                    advisors.length === 0 ||
                    selectedAdvisorConflictLevel !== null
                  }
                >
                  <Icon name="refresh" size={15} />
                  <span>
                    {busy
                      ? 'Applying cohort assignment…'
                      : activeCohort?.current_advisor_name
                        ? `Reassign ${selectedLevel} Level cohort`
                        : `Assign ${selectedLevel} Level cohort`}
                  </span>
                </button>
                {activeCohort?.current_advisor_name ? (
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={busy}
                    onClick={() => handleUnassignCohort(selectedLevel)}
                  >
                    <span>Unassign {selectedLevel}L</span>
                  </button>
                ) : null}
              </div>
            </form>

            {status ? (
              <div
                className={`notice ${status.type === 'error' ? 'error' : ''}`}
                role={status.type === 'error' ? 'alert' : 'status'}
              >
                <Icon
                  name={status.type === 'error' ? 'alert' : 'checkCircle'}
                  size={16}
                />
                <span>{status.text}</span>
              </div>
            ) : null}

            {initialLecturerPerformance.length > 0 ? (
              <div className="hod-lecturer-perf-section">
                <div className="section-bar" style={{ marginBottom: 10 }}>
                  <div>
                    <h3 className="panel-title" style={{ fontSize: 15 }}>
                      Department lecturers &amp; student exam pass rates
                    </h3>
                    <p className="panel-copy">
                      Per-lecturer advising load, cohort exam pass rate, average CGPA, and direct messaging access.
                    </p>
                  </div>
                  <span className="badge-chip mono">
                    {initialLecturerPerformance.length} lecturer(s)
                  </span>
                </div>

                <div className="results-table-wrap">
                  <table className="results-table dash-compact-table">
                    <thead>
                      <tr>
                        <th>Lecturer</th>
                        <th>Staff ID</th>
                        <th>Assigned Levels</th>
                        <th className="num-col">Students</th>
                        <th className="num-col">Exam Pass Rate</th>
                        <th className="num-col">Avg CGPA</th>
                        <th className="num-col">At Risk</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {initialLecturerPerformance.map((lec) => (
                        <tr key={lec.id}>
                          <td>
                            <strong>{lec.full_name}</strong>
                          </td>
                          <td className="mono">{lec.staff_id}</td>
                          <td className="mono">
                            {lec.assigned_levels.length > 0
                              ? lec.assigned_levels.map((l) => `${l}L`).join(', ')
                              : 'Unassigned'}
                          </td>
                          <td className="mono num-col">{lec.student_count}</td>
                          <td className="mono num-col">
                            {lec.pass_rate !== null ? (
                              <span>
                                <strong>{lec.pass_rate}%</strong>{' '}
                                <span style={{ color: 'var(--muted)', fontSize: 11.5 }}>
                                  ({lec.courses_passed}/{lec.courses_taken})
                                </span>
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="mono num-col">
                            {lec.avg_cgpa !== null ? lec.avg_cgpa.toFixed(2) : '—'}
                          </td>
                          <td className="mono num-col">
                            {lec.at_risk_count > 0 ? (
                              <span className="status-pill is-carryover">
                                {lec.at_risk_count}
                              </span>
                            ) : (
                              '0'
                            )}
                          </td>
                          <td>
                            <Link
                              href={`/dashboard/messages?chatWith=${encodeURIComponent(lec.id)}`}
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
              </div>
            ) : null}
          </>
        )}
      </section>

      <AssignmentCoverageModal
        open={coverageOpen}
        onClose={() => setCoverageOpen(false)}
        title={`Department coverage — ${departmentName || 'Your Department'}`}
        subtitle="Inspect assigned vs. unassigned levels and unassigned lecturers. Select any row to jump directly into the assignment form."
        initialTab={coverageTab}
        classCoverage={liveClassCoverage}
        lecturerRoster={liveLecturerRoster}
        onAssignLevel={(lvl) => {
          setSelectedLevel(lvl);
          setStatus(null);
          formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }}
        onAssignLecturer={(staffId) => {
          setNewAdvisorStaffId(staffId);
          setStatus(null);
          formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }}
      />
    </>
  );
}
