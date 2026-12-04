'use client';

import { useState } from 'react';
import { createWorker } from 'tesseract.js';
import {
  calculateGradeFromScore,
  getAcademicSessions,
  getCurrentAcademicSession,
  parseOcrCourses,
  type ParsedOcrCourse,
} from '@/lib/academic';
import { normalizeMatric } from '@/lib/identity';
import type { StudentAcademicOverview } from '@/lib/types';
import { Icon } from './icons';

const SESSIONS = getAcademicSessions();

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function OcrUploader({
  matricNo,
  onSubmitted,
}: {
  matricNo: string;
  onSubmitted?: (overview: StudentAcademicOverview) => void;
}) {
  const [file, setFile] = useState<File | undefined>();
  const [text, setText] = useState('');
  const [session, setSession] = useState<string>(getCurrentAcademicSession());
  const [semester, setSemester] = useState<1 | 2>(1);
  const [parsedRows, setParsedRows] = useState<ParsedOcrCourse[]>([]);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState<'idle' | 'scanning' | 'submitting'>('idle');
  const [status, setStatus] = useState<{
    type: 'success' | 'error' | 'warning';
    text: string;
  } | null>(null);

  const normalizedTarget = matricNo ? normalizeMatric(matricNo) : '';
  const hasMatch =
    Boolean(normalizedTarget) &&
    Boolean(text) &&
    normalizeMatric(text).includes(normalizedTarget);

  const currentStep = text ? 3 : file ? 2 : 1;

  function selectFile(nextFile?: File) {
    if (!nextFile) return;
    setFile(nextFile);
    setText('');
    setParsedRows([]);
    setStatus(null);
  }

  function handleOcrTextChange(nextText: string) {
    setText(nextText);
    setParsedRows(parseOcrCourses(nextText));
  }

  function updateRow(
    idx: number,
    patch: Partial<{ course_code: string; course_title: string; units: number; score: number }>
  ) {
    setParsedRows((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        const nextScore = patch.score !== undefined ? patch.score : row.score;
        const nextUnits = patch.units !== undefined ? patch.units : row.units;
        const graded = calculateGradeFromScore(nextScore);
        return {
          ...row,
          ...patch,
          units: nextUnits,
          score: nextScore,
          grade: graded.grade,
          grade_point: graded.gradePoint,
          passed: graded.passed,
        };
      })
    );
  }

  function addManualRow() {
    const graded = calculateGradeFromScore(70);
    setParsedRows((prev) => [
      ...prev,
      {
        course_code: '',
        course_title: '',
        units: 3,
        score: 70,
        grade: graded.grade,
        grade_point: graded.gradePoint,
        passed: graded.passed,
      },
    ]);
  }

  function removeRow(idx: number) {
    setParsedRows((prev) => prev.filter((_, i) => i !== idx));
  }

  async function scan() {
    if (!file || busy !== 'idle') return;
    setBusy('scanning');
    setStatus({
      type: 'warning',
      text: 'Scanning document locally in your browser…',
    });

    const worker = await createWorker('eng');
    try {
      const { data } = await worker.recognize(file);
      setText(data.text);
      const courses = parseOcrCourses(data.text);
      setParsedRows(courses);

      const matched =
        Boolean(normalizedTarget) &&
        normalizeMatric(data.text).includes(normalizedTarget);
      setStatus(
        matched
          ? {
              type: 'success',
              text: `Matriculation number ${normalizedTarget} verified (${courses.length} course row${courses.length === 1 ? '' : 's'} detected). Review the table below and submit.`,
            }
          : {
              type: 'error',
              text: 'No matching matriculation number was detected; this document cannot be submitted.',
            }
      );
    } catch (err) {
      setStatus({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Unable to scan this image. Try a clearer result slip.',
      });
    } finally {
      await worker.terminate();
      setBusy('idle');
    }
  }

  async function submit() {
    if (!hasMatch || busy !== 'idle') return;
    setBusy('submitting');
    setStatus({
      type: 'warning',
      text: 'Saving verified result slip and course breakdown…',
    });

    try {
      const res = await fetch('/api/portal/results', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ocrText: text,
          documentName: file?.name || 'result-slip',
          session,
          semester,
          courses: parsedRows.filter((r) => r.course_code.trim().length >= 3),
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        studentOverview?: StudentAcademicOverview;
      };
      if (!res.ok) {
        setStatus({
          type: 'error',
          text: data.error || 'Unable to submit verified result.',
        });
        return;
      }

      if (data.studentOverview && onSubmitted) {
        onSubmitted(data.studentOverview);
      }
      setStatus({
        type: 'success',
        text: `Result verification saved for ${session} (${semester === 1 ? 'First' : 'Second'} Semester).`,
      });
    } finally {
      setBusy('idle');
    }
  }

  return (
    <section
      className="card panel"
      id="verification"
      aria-labelledby="ocr-heading"
    >
      <div className="panel-header">
        <div className="panel-title-wrap">
          <div className="panel-icon">
            <Icon name="scan" size={19} />
          </div>
          <div>
            <h2 className="panel-title" id="ocr-heading">
              Result OCR verification
            </h2>
            <p className="panel-copy">
              Upload your result slip to verify your matriculation number and
              populate your semester table.
            </p>
          </div>
        </div>
        {normalizedTarget ? (
          <span className="badge-chip mono" title="Expected matriculation number">
            <Icon name="hash" size={12} />
            {normalizedTarget}
          </span>
        ) : null}
      </div>

      <div className="ocr-steps" aria-label="Verification progress">
        <div className={`ocr-step ${currentStep >= 1 ? 'active' : ''}`}>
          <span className="ocr-step-num">1</span>
          <span>Select slip</span>
        </div>
        <div className={`ocr-step ${currentStep >= 2 ? 'active' : ''}`}>
          <span className="ocr-step-num">2</span>
          <span>Local OCR scan</span>
        </div>
        <div className={`ocr-step ${currentStep >= 3 ? 'active' : ''}`}>
          <span className="ocr-step-num">3</span>
          <span>Review table &amp; submit</span>
        </div>
      </div>

      <div className="form-grid-2" style={{ marginBottom: 14 }}>
        <div className="field">
          <label htmlFor="ocr-session">Academic session</label>
          <select
            id="ocr-session"
            value={session}
            onChange={(e) => setSession(e.target.value)}
          >
            {SESSIONS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <label htmlFor="ocr-semester">Semester</label>
          <select
            id="ocr-semester"
            value={semester}
            onChange={(e) => setSemester(e.target.value === '2' ? 2 : 1)}
          >
            <option value={1}>First Semester</option>
            <option value={2}>Second Semester</option>
          </select>
        </div>
      </div>

      <div
        className={`upload-zone ${dragging ? 'is-dragging' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          selectFile(e.dataTransfer.files?.[0]);
        }}
      >
        <div className="upload-zone-icon">
          <Icon name="upload" size={20} />
        </div>
        <div className="upload-zone-title">
          Drop your result slip image here, or click to browse
        </div>
        <div className="upload-zone-sub">
          Supports PNG, JPG, and WebP screenshots. Recognition runs locally in
          your browser.
        </div>
        <input
          type="file"
          accept="image/*"
          className="upload-file-input"
          aria-label="Upload academic result image"
          onChange={(e) => selectFile(e.target.files?.[0])}
        />
      </div>

      {file ? (
        <div className="file-chip">
          <div className="file-chip-info">
            <Icon name="fileText" size={16} />
            <strong>{file.name}</strong>
            <span>{formatBytes(file.size)}</span>
          </div>
          <button
            type="button"
            className="ghost-button"
            onClick={() => {
              setFile(undefined);
              setText('');
              setParsedRows([]);
              setStatus(null);
            }}
          >
            Clear
          </button>
        </div>
      ) : null}

      <div className="card-actions">
        <button
          type="button"
          className="primary-button"
          disabled={!file || busy !== 'idle'}
          onClick={scan}
        >
          <Icon name="scan" size={16} />
          <span>{busy === 'scanning' ? 'Scanning…' : 'Scan document'}</span>
        </button>

        {text ? (
          <button
            type="button"
            className="secondary-button"
            disabled={!hasMatch || busy !== 'idle'}
            onClick={submit}
          >
            <Icon name="checkCircle" size={16} />
            <span>
              {busy === 'submitting' ? 'Submitting…' : 'Submit verified result'}
            </span>
          </button>
        ) : null}
      </div>

      {text ? (
        <div className="ocr-review">
          <div className="field">
            <div className="field-header">
              <label htmlFor="ocr-extracted-text">Extracted OCR text</label>
              <span className="field-hint">
                {hasMatch
                  ? `Matches ${normalizedTarget}`
                  : 'Matriculation number not matched'}
              </span>
            </div>
            <textarea
              id="ocr-extracted-text"
              className="ocr-textarea"
              value={text}
              onChange={(e) => handleOcrTextChange(e.target.value)}
            />
          </div>

          <div className="ocr-parsed-header">
            <div>
              <strong>OCR Output Preview Table</strong>
              <span>
                Verify or adjust extracted course rows before saving to your
                academic transcript.
              </span>
            </div>
            <button
              type="button"
              className="secondary-button"
              onClick={addManualRow}
            >
              <Icon name="plus" size={15} />
              <span>Add course row</span>
            </button>
          </div>

          <div className="results-table-wrap">
            <table className="results-table">
              <thead>
                <tr>
                  <th>Course Code</th>
                  <th>Course Title</th>
                  <th>Units</th>
                  <th>Score</th>
                  <th>Grade</th>
                  <th>GP</th>
                  <th>Status</th>
                  <th aria-label="Remove row" />
                </tr>
              </thead>
              <tbody>
                {parsedRows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="results-empty-cell">
                      No course rows automatically detected in OCR text. Click
                      &ldquo;Add course row&rdquo; to enter courses from the
                      scanned slip.
                    </td>
                  </tr>
                ) : (
                  parsedRows.map((row, idx) => (
                    <tr key={`${idx}-${row.course_code}`}>
                      <td>
                        <input
                          type="text"
                          className="table-input mono"
                          value={row.course_code}
                          placeholder="CSC 301"
                          onChange={(e) =>
                            updateRow(idx, {
                              course_code: e.target.value.toUpperCase(),
                            })
                          }
                        />
                      </td>
                      <td>
                        <input
                          type="text"
                          className="table-input"
                          value={row.course_title}
                          placeholder="Course title"
                          onChange={(e) =>
                            updateRow(idx, { course_title: e.target.value })
                          }
                        />
                      </td>
                      <td style={{ width: 78 }}>
                        <input
                          type="text"
                          className="table-input mono"
                          value={String(row.units)}
                          onChange={(e) => {
                            const val = Number.parseInt(e.target.value || '0', 10);
                            updateRow(idx, {
                              units: Number.isFinite(val) ? Math.max(1, Math.min(12, val)) : 1,
                            });
                          }}
                        />
                      </td>
                      <td style={{ width: 88 }}>
                        <input
                          type="text"
                          className="table-input mono"
                          value={String(row.score)}
                          onChange={(e) => {
                            const val = Number.parseFloat(e.target.value || '0');
                            updateRow(idx, {
                              score: Number.isFinite(val) ? Math.max(0, Math.min(100, val)) : 0,
                            });
                          }}
                        />
                      </td>
                      <td>
                        <span className={`grade-badge grade-${row.grade}`}>
                          {row.grade}
                        </span>
                      </td>
                      <td className="mono">{row.grade_point.toFixed(1)}</td>
                      <td>
                        <span
                          className={`status-pill ${row.passed ? 'is-passed' : 'is-carryover'}`}
                        >
                          {row.passed ? 'Passed' : 'Carryover'}
                        </span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="icon-button"
                          aria-label="Remove course row"
                          onClick={() => removeRow(idx)}
                        >
                          <Icon name="trash" size={14} />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {status ? (
        <div
          className={`notice ${
            status.type === 'error'
              ? 'error'
              : status.type === 'warning'
                ? 'warning'
                : ''
          }`}
          role={status.type === 'error' ? 'alert' : 'status'}
        >
          <Icon
            name={
              status.type === 'error'
                ? 'alert'
                : status.type === 'warning'
                  ? 'spark'
                  : 'checkCircle'
            }
            size={16}
          />
          <span>{status.text}</span>
        </div>
      ) : null}
    </section>
  );
}
