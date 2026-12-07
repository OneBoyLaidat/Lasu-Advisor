'use client';

import { useMemo, useState } from 'react';
import { createWorker } from 'tesseract.js';
import {
  calculateGradeFromScore,
  detectSessionAndSemester,
  evaluateResultScanAnomalies,
  getAcademicSessions,
  getCurrentAcademicSession,
  parseOcrCourses,
  type ParsedOcrCourse,
} from '@/lib/academic';
import { normalizeMatric } from '@/lib/identity';
import { buildDummyTranscriptFixtures } from '@/lib/pdf-test-fixtures';
import type {
  ResultScanFault,
  ResultScanLog,
  StudentAcademicOverview,
} from '@/lib/types';
import { Icon } from './icons';

const BASE_SESSIONS = getAcademicSessions();

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function isPdfFile(file: File): boolean {
  return (
    file.type === 'application/pdf' ||
    file.name.toLowerCase().endsWith('.pdf')
  );
}

type TextItemLike = {
  str: string;
  transform: number[];
};

function groupPdfPageText(items: unknown[]): string {
  const rows = new Map<number, Array<{ x: number; str: string }>>();
  for (const raw of items) {
    const item = raw as Partial<TextItemLike>;
    if (
      typeof item.str !== 'string' ||
      !item.str.trim() ||
      !Array.isArray(item.transform)
    ) {
      continue;
    }
    const y = Math.round((item.transform[5] ?? 0) / 3) * 3;
    const x = item.transform[4] ?? 0;
    const existing = rows.get(y) ?? [];
    existing.push({ x, str: item.str });
    rows.set(y, existing);
  }

  return Array.from(rows.keys())
    .sort((a, b) => b - a)
    .map((y) =>
      (rows.get(y) ?? [])
        .sort((a, b) => a.x - b.x)
        .map((chunk) => chunk.str)
        .join('  ')
    )
    .join('\n');
}

export function OcrUploader({
  matricNo,
  onSubmitted,
  onScansUpdated,
}: {
  matricNo: string;
  onSubmitted?: (overview: StudentAcademicOverview) => void;
  onScansUpdated?: (scans: ResultScanLog[]) => void;
}) {
  const [file, setFile] = useState<File | undefined>();
  const [text, setText] = useState('');
  const [session, setSession] = useState<string>(getCurrentAcademicSession());
  const [sessionOptions, setSessionOptions] = useState<string[]>(BASE_SESSIONS);
  const [semester, setSemester] = useState<1 | 2>(1);
  const [parsedRows, setParsedRows] = useState<ParsedOcrCourse[]>([]);
  const [scanMeta, setScanMeta] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState<'idle' | 'scanning' | 'submitting'>('idle');
  const [serverFaults, setServerFaults] = useState<ResultScanFault[] | null>(null);
  const [notifiedServer, setNotifiedServer] = useState(false);
  const [status, setStatus] = useState<{
    type: 'success' | 'error' | 'warning';
    text: string;
  } | null>(null);

  const normalizedTarget = matricNo ? normalizeMatric(matricNo) : '';

  const liveEval = useMemo(() => {
    if (!text.trim()) return null;
    return evaluateResultScanAnomalies({
      ocrText: text,
      expectedMatric: normalizedTarget,
      courses: parsedRows,
    });
  }, [text, normalizedTarget, parsedRows]);

  const hasMatch = liveEval?.matricMatched ?? false;
  const activeFaults = serverFaults ?? liveEval?.faults ?? [];
  const currentStep = text ? 3 : file ? 2 : 1;

  function applyDetectedTerm(extracted: string) {
    const detected = detectSessionAndSemester(extracted);
    if (detected.session) {
      setSessionOptions((prev) =>
        prev.includes(detected.session!) ? prev : [detected.session!, ...prev]
      );
      setSession(detected.session);
    }
    if (detected.semester) {
      setSemester(detected.semester);
    }
  }

  function selectFile(nextFile?: File) {
    if (!nextFile) return;
    setFile(nextFile);
    setText('');
    setParsedRows([]);
    setScanMeta(null);
    setServerFaults(null);
    setNotifiedServer(false);
    setStatus(null);
  }

  function downloadSamplePassingPdf() {
    const matricForSample = normalizedTarget || 'CSC/26/0001';
    const fixture = buildDummyTranscriptFixtures(matricForSample).validPassing;
    const blob = new Blob([new Uint8Array(fixture.pdfBytes)], {
      type: 'application/pdf',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `lasu-sample-passing-${matricForSample.replace(/[^A-Z0-9]+/gi, '_')}.pdf`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function updateRow(
    idx: number,
    patch: Partial<{
      course_code: string;
      course_title: string;
      units: number;
      score: number;
    }>
  ) {
    setServerFaults(null);
    setNotifiedServer(false);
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
    setServerFaults(null);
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
    setServerFaults(null);
    setParsedRows((prev) => prev.filter((_, i) => i !== idx));
  }

  async function extractPdfTextAndOcr(pdfFile: File): Promise<{
    extractedText: string;
    pageCount: number;
    mode: 'pdf-text' | 'pdf-ocr';
  }> {
    const pdfjs = await import('pdfjs-dist');
    pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

    const buffer = await pdfFile.arrayBuffer();
    const doc = await pdfjs.getDocument({ data: new Uint8Array(buffer) }).promise;
    const pageCount = doc.numPages;

    const embeddedPages: string[] = [];
    for (let p = 1; p <= pageCount; p += 1) {
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      embeddedPages.push(groupPdfPageText(tc.items));
    }
    const combinedEmbedded = embeddedPages.join('\n').trim();
    const compactLen = combinedEmbedded.replace(/\s+/g, '').length;

    if (
      compactLen >= 60 &&
      (parseOcrCourses(combinedEmbedded).length > 0 ||
        /LAGOS\s+STATE\s+UNIVERSITY|MATRICULATION|COURSE\s+CODE/i.test(
          combinedEmbedded
        ))
    ) {
      return {
        extractedText: combinedEmbedded,
        pageCount,
        mode: 'pdf-text',
      };
    }

    const worker = await createWorker('eng');
    const ocrPages: string[] = [];
    try {
      for (let p = 1; p <= pageCount; p += 1) {
        setStatus({
          type: 'warning',
          text: `Running local OCR on PDF page ${p} of ${pageCount}…`,
        });

        const page = await doc.getPage(p);
        const viewport = page.getViewport({ scale: 2.2 });
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const ctx2d = canvas.getContext('2d');
        if (!ctx2d) {
          throw new Error('Unable to initialize canvas for PDF OCR rendering.');
        }

        await page.render({ canvas, canvasContext: ctx2d, viewport }).promise;
        const { data } = await worker.recognize(canvas);
        if (data.text.trim()) {
          ocrPages.push(data.text.trim());
        }
        canvas.width = 0;
        canvas.height = 0;
      }
    } finally {
      await worker.terminate();
    }

    return {
      extractedText: ocrPages.join('\n\n'),
      pageCount,
      mode: 'pdf-ocr',
    };
  }

  async function scan() {
    if (!file || busy !== 'idle') return;
    setBusy('scanning');
    setScanMeta(null);
    setServerFaults(null);
    setNotifiedServer(false);

    try {
      let extractedText = '';
      if (isPdfFile(file)) {
        setStatus({
          type: 'warning',
          text: 'Inspecting PDF result slip locally in your browser…',
        });
        const pdfResult = await extractPdfTextAndOcr(file);
        extractedText = pdfResult.extractedText;
        setScanMeta(
          `PDF · ${pdfResult.pageCount} page${pdfResult.pageCount === 1 ? '' : 's'} · ${
            pdfResult.mode === 'pdf-text'
              ? 'Direct PDF text extraction'
              : 'Page-rendered OCR'
          }`
        );
      } else {
        setStatus({
          type: 'warning',
          text: 'Scanning image result slip locally in your browser…',
        });
        const worker = await createWorker('eng');
        try {
          const { data } = await worker.recognize(file);
          extractedText = data.text;
          setScanMeta('Image OCR');
        } finally {
          await worker.terminate();
        }
      }

      setText(extractedText);
      const courses = parseOcrCourses(extractedText);
      setParsedRows(courses);
      applyDetectedTerm(extractedText);

      const preview = evaluateResultScanAnomalies({
        ocrText: extractedText,
        expectedMatric: normalizedTarget,
        courses,
      });

      if (!preview.matricMatched) {
        const hasNaMatric = /MATRICULATION\s+NUMBER\s*[:\s]*N\s*\/\s*A/i.test(
          extractedText
        );
        setStatus({
          type: 'error',
          text: hasNaMatric
            ? `Matriculation Number shows "N/A" instead of ${normalizedTarget}. Submit below to log the mismatch and notify your Level Advisor, or upload your correct slip.`
            : `${preview.anomalies[0] || `No matching matriculation number (${normalizedTarget}) found.`}`,
        });
      } else if (preview.faults.length > 0) {
        setStatus({
          type: 'warning',
          text: `Matriculation number ${normalizedTarget} verified (${courses.length} course row${
            courses.length === 1 ? '' : 's'
          } detected), with ${preview.faults.length} academic fault flag${
            preview.faults.length === 1 ? '' : 's'
          } ready to alert your advisor upon submission.`,
        });
      } else {
        setStatus({
          type: 'success',
          text: `Matriculation number ${normalizedTarget} verified (${courses.length} course row${
            courses.length === 1 ? '' : 's'
          } detected). Review the table below and submit.`,
        });
      }
    } catch (err) {
      setStatus({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Unable to scan this document. Upload a valid LASU PDF or clear image result slip.',
      });
    } finally {
      setBusy('idle');
    }
  }

  async function submit() {
    if (!text.trim() || busy !== 'idle') return;
    setBusy('submitting');
    setStatus({
      type: 'warning',
      text: hasMatch
        ? 'Validating PDF result slip, checking academic thresholds, and updating transcript…'
        : 'Logging matriculation mismatch and dispatching advisor alert…',
    });

    try {
      const res = await fetch('/api/students/results/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ocrText: text,
          documentName: file?.name || 'result-slip.pdf',
          session,
          semester,
          courses: parsedRows.filter((r) => r.course_code.trim().length >= 3),
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        matricMatched?: boolean;
        validationStatus?: string;
        computedGpa?: number | null;
        faults?: ResultScanFault[];
        notificationsDispatched?: boolean;
        recentScans?: ResultScanLog[];
        studentOverview?: StudentAcademicOverview;
      };

      if (data.recentScans && onScansUpdated) {
        onScansUpdated(data.recentScans);
      }
      if (Array.isArray(data.faults)) {
        setServerFaults(data.faults);
      }

      if (!res.ok) {
        setNotifiedServer(data.matricMatched === false);
        setStatus({
          type: 'error',
          text:
            data.error ||
            'Matriculation mismatch detected. Scan logged and Level Advisor notified.',
        });
        return;
      }

      if (data.studentOverview && onSubmitted) {
        onSubmitted(data.studentOverview);
      }
      setNotifiedServer(Boolean(data.notificationsDispatched));

      if (data.notificationsDispatched && (data.faults?.length ?? 0) > 0) {
        setStatus({
          type: 'warning',
          text: `Result saved for ${session} (${
            semester === 1 ? 'First' : 'Second'
          } Semester) with ${data.faults?.length} fault flag(s). Alerts sent to you and your Level Advisor.`,
        });
      } else {
        setStatus({
          type: 'success',
          text: `Result verification saved for ${session} (${
            semester === 1 ? 'First' : 'Second'
          } Semester)${
            data.computedGpa !== null && data.computedGpa !== undefined
              ? ` · Semester GPA ${data.computedGpa.toFixed(2)}`
              : ''
          }.`,
        });
      }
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
              PDF result scanner &amp; validation
            </h2>
            <p className="panel-copy">
              Upload your LASU PDF academic statement of results (or clear slip
              image) to verify your matriculation number, inspect academic
              faults, and populate your semester transcript.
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
          <span>Select PDF slip</span>
        </div>
        <div className={`ocr-step ${currentStep >= 2 ? 'active' : ''}`}>
          <span className="ocr-step-num">2</span>
          <span>PDF extract &amp; OCR</span>
        </div>
        <div className={`ocr-step ${currentStep >= 3 ? 'active' : ''}`}>
          <span className="ocr-step-num">3</span>
          <span>Validate &amp; submit</span>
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
            {sessionOptions.map((s) => (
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
          Drop your LASU PDF result statement here, or click to browse
        </div>
        <div className="upload-zone-sub">
          Supports multi-page LASU PDF result statements (digital or scanned)
          and PNG/JPG screenshots. Processing runs locally in your browser.
        </div>
        <input
          type="file"
          accept="application/pdf,.pdf,image/*"
          className="upload-file-input"
          aria-label="Upload PDF academic result slip"
          onChange={(e) => selectFile(e.target.files?.[0])}
        />
      </div>

      {file ? (
        <div className="file-chip">
          <div className="file-chip-info">
            <Icon name="fileText" size={16} />
            <strong>{file.name}</strong>
            <span>
              {formatBytes(file.size)}
              {scanMeta ? ` · ${scanMeta}` : ''}
            </span>
          </div>
          <button
            type="button"
            className="ghost-button"
            onClick={() => {
              setFile(undefined);
              setText('');
              setParsedRows([]);
              setScanMeta(null);
              setServerFaults(null);
              setNotifiedServer(false);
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
          <span>{busy === 'scanning' ? 'Scanning PDF…' : 'Scan PDF / document'}</span>
        </button>

        <button
          type="button"
          className="ghost-button"
          disabled={busy !== 'idle'}
          onClick={downloadSamplePassingPdf}
        >
          <Icon name="fileText" size={16} />
          <span>Download sample passing PDF</span>
        </button>

        {text ? (
          <button
            type="button"
            className="secondary-button"
            disabled={busy !== 'idle'}
            onClick={submit}
          >
            <Icon name={hasMatch ? 'checkCircle' : 'alert'} size={16} />
            <span>
              {busy === 'submitting'
                ? 'Validating…'
                : hasMatch
                  ? 'Submit & validate PDF'
                  : 'Log mismatch & notify advisor'}
            </span>
          </button>
        ) : null}
      </div>

      {text && activeFaults.length > 0 ? (
        <div className="scan-fault-list" role="region" aria-label="Detected validation flags">
          {activeFaults.map((fault, idx) => (
            <div
              key={`${fault.code}-${idx}`}
              className={`scan-fault-item ${
                fault.severity === 'danger' ? 'is-danger' : 'is-warning'
              }`}
            >
              <Icon name="alert" size={15} />
              <div>
                <strong className="mono">{fault.code}</strong>
                <span>{fault.message}</span>
              </div>
            </div>
          ))}
          {notifiedServer ? (
            <div className="scan-fault-item is-info">
              <Icon name="bell" size={15} />
              <div>
                <strong>Notifications dispatched</strong>
                <span>
                  Both your notification inbox and your assigned Level Advisor
                  have been alerted.
                </span>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {text ? (
        <div className="ocr-review">
          <div className="ocr-parsed-header">
            <div>
              <strong>OCR Output Preview Table</strong>
              <span>
                {hasMatch
                  ? `Matriculation ${normalizedTarget} matched`
                  : `Mismatch (${liveEval?.extractedMatric || 'no matric found'})`}
                {liveEval?.computedGpa !== null && liveEval?.computedGpa !== undefined
                  ? ` · Preview GPA ${liveEval.computedGpa.toFixed(2)}`
                  : ''}
                {' · '}Verify or adjust extracted course rows before saving to your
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
                      No course rows automatically detected in extracted text.
                      Click &ldquo;Add course row&rdquo; to enter courses from
                      the scanned slip.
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
                          placeholder="CSD 027"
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
                              units: Number.isFinite(val)
                                ? Math.max(1, Math.min(12, val))
                                : 1,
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
                              score: Number.isFinite(val)
                                ? Math.max(0, Math.min(100, val))
                                : 0,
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
                          className={`status-pill ${
                            row.passed ? 'is-passed' : 'is-carryover'
                          }`}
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
