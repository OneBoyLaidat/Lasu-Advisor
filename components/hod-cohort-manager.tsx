'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RoleHolderSummary } from '@/lib/scope';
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
import {
  RoleReassignConfirmModal,
  ValidationAlertModal,
} from './role-action-modals';

type ValidationAlertState = {
  open: boolean;
  title: string;
  message: string;
  detail?: string | null;
  tone?: 'warning' | 'danger' | 'info';
};

type PendingCohortReplace = {
  targetLevel: number;
  currentHolderName: string;
  currentHolderStaffId: string | null;
  newAdvisorName: string;
  newAdvisorStaffId: string;
};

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
  const router = useRouter();
  const [levels, setLevels] = useState<CohortLevelRow[]>(initialLevels ?? []);
  const [advisors, setAdvisors] = useState<CohortAdvisorOption[]>(
    (initialAdvisors ?? []).filter((a) => a.role === 'lecturer')
  );
  const [lecturerPerformance, setLecturerPerformance] = useState<
    HodLecturerPerformanceRow[]
  >(initialLecturerPerformance);
  const [selectedLevel, setSelectedLevel] = useState<number>(
    initialLevels?.find((l) => l.student_count > 0)?.level ??
      initialLevels?.[0]?.level ??
      100
  );
  const [newAdvisorStaffId, setNewAdvisorStaffId] = useState<string>(() => {
    const firstAvailable = (initialAdvisors ?? []).find(
      (a) => a.role === 'lecturer' && a.assigned_levels.length === 0
    );
    return firstAvailable?.staff_id ?? '';
  });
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
  const [showLecturerPicker, setShowLecturerPicker] = useState(false);
  const [pendingUnassign, setPendingUnassign] = useState<{
    level: number;
    advisorName: string | null;
  } | null>(null);
  const [pendingCohortReplace, setPendingCohortReplace] =
    useState<PendingCohortReplace | null>(null);
  const [validationAlert, setValidationAlert] = useState<ValidationAlertState>({
    open: false,
    title: '',
    message: '',
    tone: 'warning',
  });

  const formRef = useRef<HTMLFormElement | null>(null);

  const lecturerAdvisors = useMemo(
    () => advisors.filter((a) => a.role === 'lecturer'),
    [advisors]
  );

  // Dropdown & cohort assignment picker show ONLY unassigned lecturers in this department
  const availableLecturers = useMemo(
    () =>
      lecturerAdvisors.filter(
        (a) => a.assigned_levels.filter((lvl) => lvl <= 400).length === 0
      ),
    [lecturerAdvisors]
  );

  useEffect(() => {
    setNewAdvisorStaffId((prev) => {
      if (prev && availableLecturers.some((a) => a.staff_id === prev)) {
        return prev;
      }
      return availableLecturers[0]?.staff_id ?? '';
    });
  }, [availableLecturers]);

  useEffect(() => {
    if (!pendingUnassign) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !busy) {
        setPendingUnassign(null);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pendingUnassign, busy]);

  const applyCohortPayload = useCallback(
    (data: {
      levels?: CohortLevelRow[];
      advisors?: CohortAdvisorOption[];
      lecturerPerformance?: HodLecturerPerformanceRow[];
    }) => {
      if (data.levels) setLevels(data.levels);
      if (data.advisors) {
        setAdvisors(data.advisors.filter((a) => a.role === 'lecturer'));
      }
      if (data.lecturerPerformance) {
        setLecturerPerformance(data.lecturerPerformance);
      }
    },
    []
  );

  const loadCohorts = useCallback(async () => {
    try {
      const res = await fetch('/api/advisers/reassign', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as {
        levels?: CohortLevelRow[];
        advisors?: CohortAdvisorOption[];
        lecturerPerformance?: HodLecturerPerformanceRow[];
      };
      applyCohortPayload(data);
      const nextLevels = data.levels ?? [];
      if (nextLevels.length > 0) {
        setSelectedLevel((prev) =>
          nextLevels.some((l) => l.level === prev)
            ? prev
            : nextLevels.find((l) => l.student_count > 0)?.level ?? nextLevels[0].level
        );
      }
    } finally {
      setLoading(false);
    }
  }, [applyCohortPayload]);

  useEffect(() => {
    if (!initialLevels) {
      loadCohorts();
    }
  }, [initialLevels, loadCohorts]);

  const cappedLevels = useMemo(
    () => levels.filter((row) => row.level >= 100 && row.level <= 400),
    [levels]
  );

  // Derive live coverage dynamically from levels & lecturers so modal/cards update instantly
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
    if (lecturerAdvisors.length === 0 && initialLecturerRoster) {
      return initialLecturerRoster;
    }
    return lecturerAdvisors.map((a) => ({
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
  }, [lecturerAdvisors, initialLecturerRoster, departmentName]);

  const assignedLevelsCount = liveClassCoverage.filter((c) => c.assigned).length;
  const unassignedLevelsCount = liveClassCoverage.filter((c) => !c.assigned).length;
  const unassignedLecturersCount = availableLecturers.length;

  const activeCohort = cappedLevels.find((l) => l.level === selectedLevel);

  function showAlert(
    title: string,
    message: string,
    detail?: string | null,
    tone: 'warning' | 'danger' | 'info' = 'warning'
  ) {
    setValidationAlert({ open: true, title, message, detail, tone });
  }

  async function assignLecturerToCohort(
    targetLevel: number,
    staffId: string,
    confirmedReplace = false
  ) {
    if (busy) return;

    const normalizedStaffId = staffId.trim();
    if (availableLecturers.length === 0 || !normalizedStaffId) {
      showAlert(
        'Already assigned',
        `All lecturers in ${departmentName || 'your department'} are already assigned to 100L–400L cohorts.`,
        'Unassign an active level advisor first to make a lecturer available for assignment.',
        'warning'
      );
      return;
    }

    const chosenAdvisor = advisors.find((a) => a.staff_id === normalizedStaffId);
    if (!chosenAdvisor) {
      showAlert(
        'Lecturer unavailable',
        'Select an unassigned departmental lecturer before assigning this level cohort.'
      );
      return;
    }

    const chosenActiveLevel = chosenAdvisor.assigned_levels.find((lvl) => lvl <= 400);
    if (chosenActiveLevel === targetLevel) {
      showAlert(
        'Already assigned',
        `${chosenAdvisor.full_name} (${chosenAdvisor.staff_id}) is already assigned to ${targetLevel} Level.`
      );
      return;
    }

    if (chosenActiveLevel !== undefined) {
      showAlert(
        'Already assigned',
        `${chosenAdvisor.full_name} is already assigned to ${chosenActiveLevel} Level.`,
        'Each lecturer can advise only one cohort level at a time. Unassign their current cohort first.'
      );
      return;
    }

    const targetCohort = cappedLevels.find((l) => l.level === targetLevel);
    if (
      targetCohort?.current_advisor_id &&
      targetCohort.current_advisor_staff_id !== normalizedStaffId &&
      !confirmedReplace
    ) {
      setPendingCohortReplace({
        targetLevel,
        currentHolderName: targetCohort.current_advisor_name || 'Current Level Advisor',
        currentHolderStaffId: targetCohort.current_advisor_staff_id,
        newAdvisorName: chosenAdvisor.full_name,
        newAdvisorStaffId: chosenAdvisor.staff_id,
      });
      return;
    }

    // Optimistic snapshot & instant state update
    const snapshot = {
      levels,
      advisors,
      lecturerPerformance,
    };
    const prevAdvisorId = targetCohort?.current_advisor_id ?? null;
    const cohortStudentCount = targetCohort?.student_count ?? 0;

    setPendingCohortReplace(null);
    setShowLecturerPicker(false);
    setStatus({
      type: 'success',
      text: `${chosenAdvisor.full_name} assigned to ${targetLevel} Level (${cohortStudentCount} student(s)).`,
    });

    setLevels((prev) =>
      prev.map((row) =>
        row.level === targetLevel
          ? {
              ...row,
              current_advisor_id: chosenAdvisor.id,
              current_advisor_name: chosenAdvisor.full_name,
              current_advisor_staff_id: chosenAdvisor.staff_id,
            }
          : row
      )
    );
    setAdvisors((prev) =>
      prev.map((a) => {
        if (a.id === chosenAdvisor.id) {
          return {
            ...a,
            assigned_levels: [targetLevel],
            assigned_students: cohortStudentCount,
          };
        }
        if (prevAdvisorId && a.id === prevAdvisorId) {
          return {
            ...a,
            assigned_levels: a.assigned_levels.filter((lvl) => lvl !== targetLevel),
            assigned_students: 0,
          };
        }
        return a;
      })
    );
    setLecturerPerformance((prev) =>
      prev.map((row) => {
        if (row.id === chosenAdvisor.id) {
          return {
            ...row,
            assigned_levels: [targetLevel],
            student_count: cohortStudentCount,
          };
        }
        if (prevAdvisorId && row.id === prevAdvisorId) {
          return {
            ...row,
            assigned_levels: row.assigned_levels.filter((lvl) => lvl !== targetLevel),
            student_count: 0,
          };
        }
        return row;
      })
    );

    setBusy(true);
    try {
      const res = await fetch('/api/advisers/reassign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'assign',
          level: targetLevel,
          newAdvisorStaffId: normalizedStaffId,
          reason: reason.trim() || undefined,
          confirmedReplace,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        code?: string;
        title?: string;
        currentHolder?: RoleHolderSummary;
        reassignedCount?: number;
        newAdvisorName?: string;
        levels?: CohortLevelRow[];
        advisors?: CohortAdvisorOption[];
        lecturerPerformance?: HodLecturerPerformanceRow[];
      };

      if (!res.ok) {
        setLevels(snapshot.levels);
        setAdvisors(snapshot.advisors);
        setLecturerPerformance(snapshot.lecturerPerformance);
        setStatus(null);

        if (res.status === 409 && data.code === 'ROLE_OCCUPIED' && data.currentHolder) {
          setPendingCohortReplace({
            targetLevel,
            currentHolderName: data.currentHolder.full_name,
            currentHolderStaffId: data.currentHolder.staff_id,
            newAdvisorName: chosenAdvisor.full_name,
            newAdvisorStaffId: chosenAdvisor.staff_id,
          });
          return;
        }

        showAlert(
          data.title || (res.status === 409 ? 'Already assigned' : 'Assignment blocked'),
          data.error || 'Unable to assign cohort level advisor.'
        );
        return;
      }

      applyCohortPayload(data);
      setReason('');
      setStatus({
        type: 'success',
        text: `${data.newAdvisorName || chosenAdvisor.full_name} is now assigned to the entire ${targetLevel} Level cohort (${
          data.reassignedCount ?? cohortStudentCount
        } student(s) linked and notified).`,
      });
      onCohortUpdated?.();
      router.refresh();
    } catch {
      setLevels(snapshot.levels);
      setAdvisors(snapshot.advisors);
      setLecturerPerformance(snapshot.lecturerPerformance);
      setStatus(null);
      showAlert(
        'Network error',
        'Could not save the cohort assignment. Changes have been rolled back.',
        null,
        'danger'
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleAssignCohort(e: React.FormEvent) {
    e.preventDefault();
    await assignLecturerToCohort(selectedLevel, newAdvisorStaffId, false);
  }

  function requestUnassign(targetLevel: number, advisorName: string | null) {
    if (busy) return;
    setPendingUnassign({ level: targetLevel, advisorName });
  }

  async function executeUnassign(targetLevel: number) {
    if (busy) return;

    const targetCohort = cappedLevels.find((l) => l.level === targetLevel);
    const prevAdvisorId = targetCohort?.current_advisor_id ?? null;
    const prevAdvisorName = targetCohort?.current_advisor_name ?? null;
    const snapshot = {
      levels,
      advisors,
      lecturerPerformance,
    };

    setPendingUnassign(null);
    setStatus({
      type: 'success',
      text: prevAdvisorName
        ? `${prevAdvisorName} unassigned from ${targetLevel} Level.`
        : `${targetLevel} Level cohort unassigned.`,
    });

    // Optimistic update
    setLevels((prev) =>
      prev.map((row) =>
        row.level === targetLevel
          ? {
              ...row,
              current_advisor_id: null,
              current_advisor_name: null,
              current_advisor_staff_id: null,
            }
          : row
      )
    );
    if (prevAdvisorId) {
      setAdvisors((prev) =>
        prev.map((a) =>
          a.id === prevAdvisorId
            ? {
                ...a,
                assigned_levels: a.assigned_levels.filter((lvl) => lvl !== targetLevel),
                assigned_students: 0,
              }
            : a
        )
      );
      setLecturerPerformance((prev) =>
        prev.map((row) =>
          row.id === prevAdvisorId
            ? {
                ...row,
                assigned_levels: row.assigned_levels.filter((lvl) => lvl !== targetLevel),
                student_count: 0,
              }
            : row
        )
      );
    }

    setBusy(true);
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
        lecturerPerformance?: HodLecturerPerformanceRow[];
      };

      if (!res.ok) {
        setLevels(snapshot.levels);
        setAdvisors(snapshot.advisors);
        setLecturerPerformance(snapshot.lecturerPerformance);
        setStatus(null);
        showAlert(
          'Could not unassign cohort',
          data.error || 'Unable to unassign cohort level advisor.',
          'Previous assignment has been restored.',
          'danger'
        );
        return;
      }

      applyCohortPayload(data);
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
      router.refresh();
    } catch {
      setLevels(snapshot.levels);
      setAdvisors(snapshot.advisors);
      setLecturerPerformance(snapshot.lecturerPerformance);
      setStatus(null);
      showAlert(
        'Network error',
        'Could not unassign the cohort advisor. Previous assignment has been restored.',
        null,
        'danger'
      );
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
                Assign or reassign an unassigned departmental lecturer to a 100L–400L
                cohort across {departmentName || 'your department'}. Each lecturer can
                advise only one cohort level at a time.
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
            <div
              className="coverage-summary-row"
              role="group"
              aria-label="Department advising coverage"
            >
              <button
                type="button"
                className="coverage-trigger-pill"
                onClick={() => {
                  setCoverageTab('assigned_levels');
                  setCoverageOpen(true);
                }}
              >
                <span className="coverage-pill-label">Assigned Levels</span>
                <strong className="mono tabular-nums">{assignedLevelsCount}</strong>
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
                <strong className="mono tabular-nums">{unassignedLevelsCount}</strong>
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
                <span className="coverage-pill-label">Available Lecturers</span>
                <strong className="mono tabular-nums">{unassignedLecturersCount}</strong>
                <span className="coverage-pill-note">Inspect unassigned lecturers</span>
              </button>
            </div>

            <div className="results-table-wrap" style={{ marginBottom: 20 }}>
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
                        <strong className="tabular-nums">{row.level} Level</strong>
                      </td>
                      <td className="mono tabular-nums">
                        {row.admission_sessions.length > 0
                          ? row.admission_sessions.join(', ')
                          : '—'}
                      </td>
                      <td className="mono num-col tabular-nums">{row.student_count}</td>
                      <td>
                        {row.current_advisor_name ? (
                          <span>
                            <strong>{row.current_advisor_name}</strong>{' '}
                            <span
                              className="mono tabular-nums"
                              style={{ color: 'var(--muted)' }}
                            >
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
                              selectedLevel === row.level
                                ? 'secondary-button'
                                : 'ghost-button'
                            }
                            onClick={() => {
                              setSelectedLevel(row.level);
                              setShowLecturerPicker(true);
                              setStatus(null);
                              formRef.current?.scrollIntoView({
                                behavior: 'smooth',
                                block: 'center',
                              });
                            }}
                          >
                            {row.current_advisor_name ? 'Reassign' : 'Assign'}
                          </button>
                          {row.current_advisor_name ? (
                            <button
                              type="button"
                              className="ghost-button"
                              disabled={busy}
                              onClick={() =>
                                requestUnassign(row.level, row.current_advisor_name)
                              }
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

            <form
              ref={formRef}
              className="message-form form-group-stack"
              onSubmit={handleAssignCohort}
            >
              <div className="form-group-block">
                <p className="form-group-title">Target cohort &amp; lecturer</p>
                <div className="form-grid-2">
                  <div className="field">
                    <label htmlFor="hod-cohort-level">Level cohort (100L–400L)</label>
                    <select
                      id="hod-cohort-level"
                      value={selectedLevel}
                      onChange={(e) => {
                        setSelectedLevel(Number.parseInt(e.target.value, 10));
                        setShowLecturerPicker(true);
                      }}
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
                      <label htmlFor="hod-cohort-advisor">
                        Assign unassigned lecturer
                      </label>
                      <span className="field-hint">
                        Lecturers only · max 1 cohort each
                      </span>
                    </div>
                    <select
                      id="hod-cohort-advisor"
                      value={newAdvisorStaffId}
                      onChange={(e) => setNewAdvisorStaffId(e.target.value)}
                      disabled={availableLecturers.length === 0}
                    >
                      {availableLecturers.length === 0 ? (
                        <option value="">
                          No unassigned lecturers available — unassign a cohort first
                        </option>
                      ) : (
                        availableLecturers.map((a) => (
                          <option key={a.staff_id} value={a.staff_id}>
                            {a.full_name} ({a.staff_id}) · Unassigned lecturer
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                </div>
              </div>

              {showLecturerPicker ? (
                <div
                  className="hod-lecturer-picker"
                  role="region"
                  aria-label={`Unassigned lecturers for ${selectedLevel} Level`}
                >
                  <div className="hod-lecturer-picker-head">
                    <div>
                      <strong>
                        Available lecturer profiles for {selectedLevel} Level
                      </strong>
                      <span>
                        Showing only unassigned departmental lecturers (no HOD or busy
                        lecturer profiles).
                      </span>
                    </div>
                    <button
                      type="button"
                      className="ghost-button"
                      onClick={() => setShowLecturerPicker(false)}
                    >
                      Hide list
                    </button>
                  </div>

                  {availableLecturers.length === 0 ? (
                    <div className="empty-state" style={{ padding: '18px 16px' }}>
                      <Icon name="alert" size={18} />
                      <p className="empty-state-title">
                        All departmental lecturers are already assigned
                      </p>
                      <p className="empty-state-copy">
                        Unassigned lecturers in {departmentName || 'this department'}{' '}
                        appear here automatically once they are freed from an active
                        100L–400L cohort.
                      </p>
                      <button
                        type="button"
                        className="secondary-button empty-state-action"
                        onClick={() => {
                          setCoverageTab('assigned_levels');
                          setCoverageOpen(true);
                        }}
                      >
                        Inspect assigned levels
                      </button>
                    </div>
                  ) : (
                    <div className="hod-lecturer-picker-grid">
                      {availableLecturers.map((lec) => {
                        const isSelected = newAdvisorStaffId === lec.staff_id;
                        return (
                          <div
                            key={lec.id}
                            className={`hod-lecturer-picker-card ${
                              isSelected ? 'is-selected' : ''
                            }`}
                          >
                            <div className="hod-lecturer-picker-meta">
                              <strong>{lec.full_name}</strong>
                              <span className="mono tabular-nums">
                                {lec.staff_id}
                                {lec.email ? ` · ${lec.email}` : ''}
                              </span>
                            </div>
                            <div className="table-inline-actions">
                              <button
                                type="button"
                                className={
                                  isSelected ? 'secondary-button' : 'ghost-button'
                                }
                                onClick={() => setNewAdvisorStaffId(lec.staff_id)}
                              >
                                {isSelected ? 'Selected' : 'Select'}
                              </button>
                              <button
                                type="button"
                                className="primary-button"
                                disabled={busy}
                                onClick={() => {
                                  setNewAdvisorStaffId(lec.staff_id);
                                  assignLecturerToCohort(
                                    selectedLevel,
                                    lec.staff_id,
                                    false
                                  );
                                }}
                              >
                                Assign to {selectedLevel}L
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : null}

              <div className="form-group-block">
                <p className="form-group-title">Audit note &amp; confirmation</p>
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
                    disabled={busy}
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
                      onClick={() =>
                        requestUnassign(selectedLevel, activeCohort.current_advisor_name)
                      }
                    >
                      <span>Unassign {selectedLevel}L</span>
                    </button>
                  ) : null}
                </div>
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

            {lecturerPerformance.length > 0 ? (
              <div className="hod-lecturer-perf-section">
                <div className="section-bar" style={{ marginBottom: 10 }}>
                  <div>
                    <h3 className="panel-title" style={{ fontSize: 15 }}>
                      Department lecturers &amp; student exam pass rates
                    </h3>
                    <p className="panel-copy">
                      Per-lecturer advising load, cohort exam pass rate, average CGPA,
                      one-click unassign, and direct messaging access.
                    </p>
                  </div>
                  <span className="badge-chip mono tabular-nums">
                    {lecturerPerformance.length} lecturer(s)
                  </span>
                </div>

                <div className="results-table-wrap">
                  <table className="results-table dash-compact-table">
                    <thead>
                      <tr>
                        <th>Lecturer</th>
                        <th>Staff ID</th>
                        <th>Assigned Cohort</th>
                        <th className="num-col">Students</th>
                        <th className="num-col">Exam Pass Rate</th>
                        <th className="num-col">Avg CGPA</th>
                        <th className="num-col">At Risk</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {lecturerPerformance.map((lec) => {
                        const activeLvl = lec.assigned_levels[0];
                        return (
                          <tr key={lec.id}>
                            <td>
                              <strong>{lec.full_name}</strong>
                            </td>
                            <td className="mono tabular-nums">{lec.staff_id}</td>
                            <td className="mono tabular-nums">
                              {activeLvl !== undefined ? (
                                <span className="status-pill is-passed">
                                  {activeLvl}L Assigned
                                </span>
                              ) : (
                                <span className="status-pill is-carryover">
                                  Unassigned
                                </span>
                              )}
                            </td>
                            <td className="mono num-col tabular-nums">
                              {lec.student_count}
                            </td>
                            <td className="mono num-col tabular-nums">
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
                            <td className="mono num-col tabular-nums">
                              {lec.avg_cgpa !== null ? lec.avg_cgpa.toFixed(2) : '—'}
                            </td>
                            <td className="mono num-col tabular-nums">
                              {lec.at_risk_count > 0 ? (
                                <span className="status-pill is-carryover">
                                  {lec.at_risk_count}
                                </span>
                              ) : (
                                '0'
                              )}
                            </td>
                            <td>
                              <div className="table-inline-actions">
                                {activeLvl !== undefined ? (
                                  <button
                                    type="button"
                                    className="ghost-button"
                                    disabled={busy}
                                    onClick={() =>
                                      requestUnassign(activeLvl, lec.full_name)
                                    }
                                  >
                                    Unassign
                                  </button>
                                ) : null}
                                <Link
                                  href={`/dashboard/messages?chatWith=${encodeURIComponent(
                                    lec.id
                                  )}`}
                                  className="ghost-button"
                                >
                                  <Icon name="message" size={14} />
                                  <span>Message</span>
                                </Link>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="empty-state" style={{ marginTop: 18 }}>
                <Icon name="users" size={20} />
                <p className="empty-state-title">
                  No departmental lecturers found yet
                </p>
                <p className="empty-state-copy">
                  Lecturer pass rates, average CGPA, and one-click advising controls will
                  appear here once lecturers are assigned to{' '}
                  {departmentName || 'this department'}.
                </p>
                <button
                  type="button"
                  className="secondary-button empty-state-action"
                  onClick={() => {
                    setCoverageTab('unassigned_levels');
                    setCoverageOpen(true);
                  }}
                >
                  Inspect department coverage
                </button>
              </div>
            )}
          </>
        )}
      </section>

      <AssignmentCoverageModal
        open={coverageOpen}
        onClose={() => setCoverageOpen(false)}
        title={`Department coverage — ${departmentName || 'Your Department'}`}
        subtitle="Inspect assigned vs. unassigned levels and available departmental lecturers. Select any row to assign or unassign."
        initialTab={coverageTab}
        classCoverage={liveClassCoverage}
        lecturerRoster={liveLecturerRoster}
        onAssignLevel={(lvl) => {
          setSelectedLevel(lvl);
          setShowLecturerPicker(true);
          setStatus(null);
          formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }}
        onAssignLecturer={(staffId) => {
          setNewAdvisorStaffId(staffId);
          setShowLecturerPicker(true);
          setStatus(null);
          formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }}
        onUnassignLevel={(lvl, advisorName) => requestUnassign(lvl, advisorName)}
      />

      {pendingUnassign ? (
        <div
          className="modal-backdrop modal-backdrop-top"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="unassign-confirm-title"
          aria-describedby="unassign-confirm-desc"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busy) {
              setPendingUnassign(null);
            }
          }}
        >
          <div className="card modal-card" style={{ maxWidth: 460 }}>
            <div className="modal-header">
              <div>
                <h2 className="panel-title" id="unassign-confirm-title">
                  Unassign {pendingUnassign.level} Level advisor?
                </h2>
                <p className="panel-copy" id="unassign-confirm-desc">
                  {pendingUnassign.advisorName
                    ? `Confirm removing ${pendingUnassign.advisorName} from ${pendingUnassign.level} Level.`
                    : `Confirm clearing the active advisor for ${pendingUnassign.level} Level.`}
                </p>
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label="Cancel unassign confirmation"
                disabled={busy}
                onClick={() => setPendingUnassign(null)}
              >
                <Icon name="x" size={18} />
              </button>
            </div>

            <p style={{ fontSize: 13.5, lineHeight: 1.55, color: 'var(--ink-secondary)' }}>
              Active student-advisor threads for {pendingUnassign.level} Level will move to
              read-only Archived status, and{' '}
              {pendingUnassign.advisorName || 'the lecturer'} will immediately become
              available for assignment to another level cohort.
            </p>

            <div className="modal-footer-actions" style={{ marginTop: 20 }}>
              <button
                type="button"
                className="ghost-button"
                disabled={busy}
                onClick={() => setPendingUnassign(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="primary-button"
                disabled={busy}
                onClick={() => executeUnassign(pendingUnassign.level)}
              >
                {busy ? 'Unassigning…' : `Confirm unassign ${pendingUnassign.level}L`}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <RoleReassignConfirmModal
        open={Boolean(pendingCohortReplace)}
        title={
          pendingCohortReplace
            ? `Replace ${pendingCohortReplace.targetLevel} Level advisor?`
            : ''
        }
        description={
          pendingCohortReplace
            ? `${pendingCohortReplace.targetLevel} Level is currently advised by ${pendingCohortReplace.currentHolderName}.`
            : ''
        }
        currentHolderName={pendingCohortReplace?.currentHolderName ?? ''}
        currentHolderStaffId={pendingCohortReplace?.currentHolderStaffId ?? null}
        currentRoleLabel={
          pendingCohortReplace
            ? `${pendingCohortReplace.targetLevel} Level Advisor`
            : 'Level Advisor'
        }
        demotedRoleLabel="Unassigned Lecturer"
        newAssigneeName={pendingCohortReplace?.newAdvisorName ?? ''}
        newAssigneeStaffId={pendingCohortReplace?.newAdvisorStaffId ?? null}
        newRoleLabel={
          pendingCohortReplace
            ? `${pendingCohortReplace.targetLevel} Level Advisor`
            : 'Level Advisor'
        }
        consequenceNote={
          pendingCohortReplace
            ? `Continuing will lift the ${pendingCohortReplace.targetLevel} Level Advisor role from ${pendingCohortReplace.currentHolderName} (returning them to Unassigned Lecturer and archiving active student advising chats) and assign ${pendingCohortReplace.newAdvisorName} to ${pendingCohortReplace.targetLevel} Level.`
            : undefined
        }
        requiresFallbackDepartment={false}
        busy={busy}
        confirmLabel={
          pendingCohortReplace
            ? `Replace & assign ${pendingCohortReplace.targetLevel}L`
            : 'Confirm & continue'
        }
        onCancel={() => {
          if (!busy) setPendingCohortReplace(null);
        }}
        onConfirm={() => {
          if (!pendingCohortReplace) return;
          assignLecturerToCohort(
            pendingCohortReplace.targetLevel,
            pendingCohortReplace.newAdvisorStaffId,
            true
          );
        }}
      />

      <ValidationAlertModal
        open={validationAlert.open}
        title={validationAlert.title}
        message={validationAlert.message}
        detail={validationAlert.detail}
        tone={validationAlert.tone}
        onClose={() => setValidationAlert((prev) => ({ ...prev, open: false }))}
      />
    </>
  );
}
