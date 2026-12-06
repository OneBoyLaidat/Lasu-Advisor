'use client';

import { useCallback, useEffect, useState } from 'react';
import type { CohortAdvisorOption, CohortLevelRow } from '@/lib/types';
import { Icon } from './icons';

export function HodCohortManager({
  departmentName,
  initialLevels,
  initialAdvisors,
  onCohortUpdated,
}: {
  departmentName: string | null;
  initialLevels?: CohortLevelRow[];
  initialAdvisors?: CohortAdvisorOption[];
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

  const activeCohort = levels.find((l) => l.level === selectedLevel);

  async function handleAssignCohort(e: React.FormEvent) {
    e.preventDefault();
    if (!newAdvisorStaffId || busy) return;
    setBusy(true);
    setStatus(null);

    try {
      const res = await fetch('/api/advisers/reassign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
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
        } student(s) updated, previous chats archived read-only, notifications sent).`,
      });
      onCohortUpdated?.();
    } finally {
      setBusy(false);
    }
  }

  return (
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
                {levels.map((row) => (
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
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <form className="message-form" onSubmit={handleAssignCohort}>
            <div className="form-grid-2">
              <div className="field">
                <label htmlFor="hod-cohort-level">Level cohort</label>
                <select
                  id="hod-cohort-level"
                  value={selectedLevel}
                  onChange={(e) =>
                    setSelectedLevel(Number.parseInt(e.target.value, 10))
                  }
                >
                  {levels.map((row) => (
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
                <label htmlFor="hod-cohort-advisor">Assign lecturer / advisor</label>
                <select
                  id="hod-cohort-advisor"
                  value={newAdvisorStaffId}
                  onChange={(e) => setNewAdvisorStaffId(e.target.value)}
                  disabled={advisors.length === 0}
                >
                  {advisors.length === 0 ? (
                    <option value="">No departmental lecturers available</option>
                  ) : (
                    advisors.map((a) => (
                      <option key={a.staff_id} value={a.staff_id}>
                        {a.full_name} ({a.staff_id}) ·{' '}
                        {a.assigned_levels.length > 0
                          ? `Levels: ${a.assigned_levels.join(', ')}`
                          : 'No active cohort'}{' '}
                        · {a.assigned_students} student(s)
                      </option>
                    ))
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
                disabled={busy || advisors.length === 0}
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
        </>
      )}
    </section>
  );
}
