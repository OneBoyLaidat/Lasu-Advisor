'use client';

import Link from 'next/link';
import { useEffect, useMemo } from 'react';
import type { CohortStudentResultSummary } from '@/lib/types';
import { Icon } from './icons';

function formatDeltaLabel(delta: number | null) {
  if (delta === null) return null;
  if (delta > 0) return `↑ +${delta.toFixed(2)}`;
  if (delta < 0) return `↓ ${delta.toFixed(2)}`;
  return '→ 0.00';
}

export function StudentProfileModal({
  student,
  open,
  onClose,
  onScheduleMeeting,
}: {
  student: CohortStudentResultSummary | null;
  open: boolean;
  onClose: () => void;
  onScheduleMeeting?: (studentUserId: string) => void;
}) {
  useEffect(() => {
    if (!open) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  const carryovers = useMemo(() => {
    if (!student) return [];
    return student.semesters.flatMap((sem) =>
      sem.courses
        .filter((c) => !c.passed)
        .map((c) => ({ ...c, semesterLabel: sem.label }))
    );
  }, [student]);

  if (!open || !student) return null;

  const deltaLabel = formatDeltaLabel(student.cgpa_delta);

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="student-profile-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="card modal-card modal-card-wide student-profile-modal">
        <div className="modal-header">
          <div className="student-modal-identity">
            <div className="student-modal-title-row">
              <h2 className="panel-title" id="student-profile-modal-title">
                {student.full_name}
              </h2>
              <span className="badge-chip mono">{student.matric_no}</span>
              <span
                className={`status-pill ${
                  student.is_at_risk ? 'is-carryover' : 'is-passed'
                }`}
              >
                {student.degree_class}
              </span>
            </div>
            <p className="panel-copy">
              {student.level} Level · {student.programme}
            </p>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="Close student profile summary"
            onClick={onClose}
          >
            <Icon name="x" size={18} />
          </button>
        </div>

        <div className="student-modal-summary-grid">
          <div className="info-tile">
            <span>Cumulative GPA</span>
            <strong className="mono">
              {student.cgpa !== null ? student.cgpa.toFixed(2) : '—'}
              {deltaLabel ? (
                <span className="student-modal-delta">{deltaLabel}</span>
              ) : null}
            </strong>
          </div>
          <div className="info-tile">
            <span>Academic Trend</span>
            <strong>{student.trend_label || 'Awaiting history'}</strong>
          </div>
          <div className="info-tile">
            <span>Credits Earned</span>
            <strong className="mono">
              {student.credits_earned} / {student.credits_required}
            </strong>
          </div>
          <div className="info-tile">
            <span>Carryovers / Passed</span>
            <strong className="mono">
              {student.carryovers} failed · {student.courses_passed} passed
            </strong>
          </div>
        </div>

        {student.trend_summary ? (
          <div
            className={`scan-fault-item ${
              student.trend_severity === 'danger'
                ? 'is-danger'
                : student.trend_severity === 'warning'
                  ? 'is-warning'
                  : 'is-info'
            }`}
          >
            <Icon
              name={
                student.trend_severity === 'danger' ||
                student.trend_severity === 'warning'
                  ? 'trendingDown'
                  : 'trendingUp'
              }
              size={16}
            />
            <div>
              <strong>Trajectory summary</strong>
              <span>{student.trend_summary}</span>
            </div>
          </div>
        ) : null}

        <div className="student-modal-sections">
          <div className="student-modal-block">
            <div className="section-bar">
              <h3 className="panel-title" style={{ fontSize: 14 }}>
                Outstanding carryovers
              </h3>
              <span className="badge-chip mono">{carryovers.length}</span>
            </div>
            {carryovers.length === 0 ? (
              <div className="empty-state">
                <Icon name="checkCircle" size={18} />
                <span>No outstanding carryover courses on record.</span>
              </div>
            ) : (
              <div className="student-modal-list">
                {carryovers.map((course) => (
                  <div
                    key={`${course.id}-${course.semesterLabel}`}
                    className="student-modal-row"
                  >
                    <div>
                      <strong className="mono">{course.course_code}</strong>{' '}
                      <span>{course.course_title}</span>
                      <div className="student-modal-sub">{course.semesterLabel}</div>
                    </div>
                    <span className="status-pill is-carryover mono">
                      {course.score} ({course.grade})
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="student-modal-block">
            <div className="section-bar">
              <h3 className="panel-title" style={{ fontSize: 14 }}>
                Semester GPA history
              </h3>
              <span className="badge-chip mono">{student.semesters.length}</span>
            </div>
            {student.semesters.length === 0 ? (
              <div className="empty-state">
                <Icon name="fileText" size={18} />
                <span>No uploaded semester transcripts yet.</span>
              </div>
            ) : (
              <div className="student-modal-list">
                {student.semesters.map((sem) => (
                  <div key={sem.key} className="student-modal-row">
                    <div>
                      <strong>{sem.label}</strong>
                      <div className="student-modal-sub">
                        {sem.courses_passed} passed · {sem.carryovers} carryover
                        {sem.carryovers === 1 ? '' : 's'} · {sem.passed_units}/
                        {sem.total_units} units
                      </div>
                    </div>
                    <span className="badge-chip mono">GPA {sem.gpa.toFixed(2)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="modal-footer-actions">
          <button type="button" className="ghost-button" onClick={onClose}>
            Close
          </button>
          <div className="modal-footer-cta">
            {onScheduleMeeting ? (
              <button
                type="button"
                className="secondary-button"
                onClick={() => {
                  onScheduleMeeting(student.user_id);
                  onClose();
                }}
              >
                <Icon name="calendar" size={15} />
                <span>Schedule meeting</span>
              </button>
            ) : null}
            <Link
              href={`/dashboard/messages?chatWith=${encodeURIComponent(student.user_id)}`}
              className="primary-button"
              onClick={onClose}
            >
              <Icon name="message" size={15} />
              <span>Message {student.full_name.split(' ')[0]}</span>
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
