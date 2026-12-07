'use client';

import { useMemo, useState } from 'react';
import { getCurrentAcademicSession } from '@/lib/academic';
import type {
  AdviserRemark,
  AdvisingStudentOption,
  ComplaintCategory,
  ComplaintStatus,
  InterventionType,
  Role,
  StudentComplaint,
} from '@/lib/types';
import { Icon } from './icons';

const COMPLAINT_CATEGORIES: Array<{ value: ComplaintCategory; label: string }> = [
  { value: 'missing_result', label: 'Missing Result / Score' },
  { value: 'academic_grading', label: 'Grading / Computation Query' },
  { value: 'course_registration', label: 'Course Registration / Carryover' },
  { value: 'adviser_reassignment', label: 'Adviser Assignment Query' },
  { value: 'welfare_general', label: 'Academic Welfare / General' },
];

const INTERVENTION_OPTIONS: Array<{ value: InterventionType; label: string }> = [
  { value: 'carryover_retake', label: 'Carryover Retake Plan' },
  { value: 'recovery_meeting', label: 'Recovery Advising Meeting' },
  { value: 'workload_adjustment', label: 'Credit Workload Adjustment' },
  { value: 'missing_result_follow_up', label: 'Missing Result Follow-up' },
  { value: 'commendation', label: 'Academic Commendation' },
  { value: 'general_guidance', label: 'General Advising Guidance' },
];

function formatCategoryLabel(category: ComplaintCategory): string {
  return (
    COMPLAINT_CATEGORIES.find((c) => c.value === category)?.label ??
    category.replace(/_/g, ' ')
  );
}

function formatInterventionLabel(kind: InterventionType): string {
  return (
    INTERVENTION_OPTIONS.find((o) => o.value === kind)?.label ??
    kind.replace(/_/g, ' ')
  );
}

function complaintStatusClass(status: ComplaintStatus): string {
  if (status === 'resolved' || status === 'closed') return 'status-confirmed';
  if (status === 'in_review') return 'status-requested';
  return 'status-cancelled';
}

export function ComplaintsRemarksPanel({
  role,
  initialComplaints,
  initialRemarks,
  students = [],
}: {
  role: Role;
  initialComplaints: StudentComplaint[];
  initialRemarks: AdviserRemark[];
  students?: AdvisingStudentOption[];
}) {
  const isStaff = role === 'lecturer' || role === 'hod' || role === 'dean';

  // Complaints state
  const [complaints, setComplaints] = useState<StudentComplaint[]>(initialComplaints);
  const [complaintFilter, setComplaintFilter] = useState<'all' | 'open' | 'in_review' | 'resolved'>('all');
  const [composerOpen, setComposerOpen] = useState(false);
  const [category, setCategory] = useState<ComplaintCategory>('missing_result');
  const [subject, setSubject] = useState('');
  const [courseCode, setCourseCode] = useState('');
  const [semesterLabel, setSemesterLabel] = useState(`${getCurrentAcademicSession()} · First Semester`);
  const [description, setDescription] = useState('');
  const [submittingComplaint, setSubmittingComplaint] = useState(false);
  const [complaintNotice, setComplaintNotice] = useState<{
    type: 'ok' | 'error';
    text: string;
  } | null>(null);

  // Staff complaint resolution inline editor
  const [editingComplaintId, setEditingComplaintId] = useState<string | null>(null);
  const [nextStatus, setNextStatus] = useState<ComplaintStatus>('in_review');
  const [resolutionNote, setResolutionNote] = useState('');
  const [updatingComplaint, setUpdatingComplaint] = useState(false);

  // Adviser remarks state
  const [remarks, setRemarks] = useState<AdviserRemark[]>(initialRemarks);
  const [remarkComposerOpen, setRemarkComposerOpen] = useState(false);
  const [remarkStudentId, setRemarkStudentId] = useState<string>(
    students[0]?.user_id ?? ''
  );
  const [interventionType, setInterventionType] =
    useState<InterventionType>('general_guidance');
  const [remarkSession, setRemarkSession] = useState(getCurrentAcademicSession());
  const [remarkSemester, setRemarkSemester] = useState<1 | 2>(1);
  const [remarkText, setRemarkText] = useState('');
  const [submittingRemark, setSubmittingRemark] = useState(false);
  const [remarkNotice, setRemarkNotice] = useState<{
    type: 'ok' | 'error';
    text: string;
  } | null>(null);

  const filteredComplaints = useMemo(() => {
    if (complaintFilter === 'all') return complaints;
    if (complaintFilter === 'resolved') {
      return complaints.filter((c) => c.status === 'resolved' || c.status === 'closed');
    }
    return complaints.filter((c) => c.status === complaintFilter);
  }, [complaints, complaintFilter]);

  if (role === 'admin') return null;

  async function submitComplaint(e: React.FormEvent) {
    e.preventDefault();
    if (submittingComplaint) return;
    setSubmittingComplaint(true);
    setComplaintNotice(null);

    try {
      const res = await fetch('/api/complaints', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category,
          subject,
          description,
          courseCode: courseCode.trim() || undefined,
          semesterLabel: semesterLabel.trim() || undefined,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        complaints?: StudentComplaint[];
      };
      if (!res.ok || !data.complaints) {
        setComplaintNotice({
          type: 'error',
          text: data.error || 'Unable to submit complaint ticket.',
        });
        return;
      }
      setComplaints(data.complaints);
      setSubject('');
      setCourseCode('');
      setDescription('');
      setComposerOpen(false);
      setComplaintNotice({
        type: 'ok',
        text: 'Complaint ticket submitted and dispatched to your Level Advisor and HOD.',
      });
    } finally {
      setSubmittingComplaint(false);
    }
  }

  async function updateComplaintStatus(complaintId: string) {
    if (updatingComplaint) return;
    setUpdatingComplaint(true);
    setComplaintNotice(null);

    try {
      const res = await fetch('/api/complaints', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          complaintId,
          status: nextStatus,
          resolutionNote: resolutionNote.trim() || undefined,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        complaints?: StudentComplaint[];
      };
      if (!res.ok || !data.complaints) {
        setComplaintNotice({
          type: 'error',
          text: data.error || 'Unable to update complaint status.',
        });
        return;
      }
      setComplaints(data.complaints);
      setEditingComplaintId(null);
      setResolutionNote('');
      setComplaintNotice({
        type: 'ok',
        text: 'Complaint ticket updated and student notified.',
      });
    } finally {
      setUpdatingComplaint(false);
    }
  }

  async function submitRemark(e: React.FormEvent) {
    e.preventDefault();
    if (submittingRemark || !remarkStudentId) return;
    setSubmittingRemark(true);
    setRemarkNotice(null);

    try {
      const res = await fetch('/api/advisers/remarks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentId: remarkStudentId,
          interventionType,
          remark: remarkText,
          session: remarkSession,
          semester: remarkSemester,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        remarks?: AdviserRemark[];
      };
      if (!res.ok || !data.remarks) {
        setRemarkNotice({
          type: 'error',
          text: data.error || 'Unable to save adviser remark.',
        });
        return;
      }
      setRemarks(data.remarks);
      setRemarkText('');
      setRemarkComposerOpen(false);
      setRemarkNotice({
        type: 'ok',
        text: 'Adviser remark logged and student notified.',
      });
    } finally {
      setSubmittingRemark(false);
    }
  }

  return (
    <section className="dash-workspace-grid" aria-label="Complaints and adviser remarks">
      {/* Left: Student Complaint Tickets & Resolution Tracker */}
      <article className="card panel" id="complaints">
        <div className="panel-header">
          <div className="panel-title-wrap">
            <div className="panel-icon">
              <Icon name="alert" size={18} />
            </div>
            <div>
              <h2 className="panel-title">
                {isStaff ? 'Scoped academic complaints' : 'Academic complaints & queries'}
              </h2>
              <p className="panel-copy">
                {isStaff
                  ? 'Track and resolve missing results, grading queries, and student escalations.'
                  : 'Log missing results or academic queries and track advisor review status.'}
              </p>
            </div>
          </div>

          {!isStaff ? (
            <button
              type="button"
              className={composerOpen ? 'ghost-button' : 'primary-button'}
              onClick={() => {
                setComposerOpen((prev) => !prev);
                setComplaintNotice(null);
              }}
            >
              <Icon name={composerOpen ? 'x' : 'plus'} size={14} />
              <span>{composerOpen ? 'Close' : 'Submit complaint'}</span>
            </button>
          ) : (
            <span className="badge-chip mono">
              {complaints.filter((c) => c.status === 'open' || c.status === 'in_review').length}{' '}
              active
            </span>
          )}
        </div>

        {complaintNotice ? (
          <div
            className={`notice ${complaintNotice.type === 'error' ? 'error' : ''}`}
            role="status"
            style={{ marginBottom: 14, marginTop: 0 }}
          >
            <Icon
              name={complaintNotice.type === 'error' ? 'alert' : 'checkCircle'}
              size={16}
            />
            <span>{complaintNotice.text}</span>
          </div>
        ) : null}

        {!isStaff && composerOpen ? (
          <form className="meeting-form" onSubmit={submitComplaint}>
            <div className="meeting-form-row">
              <label className="field">
                <span>Category</span>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as ComplaintCategory)}
                >
                  {COMPLAINT_CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span>Course code (optional)</span>
                <input
                  type="text"
                  value={courseCode}
                  onChange={(e) => setCourseCode(e.target.value.toUpperCase())}
                  placeholder="e.g. CSC 301"
                  maxLength={24}
                />
              </label>
            </div>

            <div className="meeting-form-row">
              <label className="field">
                <span>Subject</span>
                <input
                  type="text"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Concise summary of the issue"
                  minLength={4}
                  maxLength={160}
                  required
                />
              </label>

              <label className="field">
                <span>Affected semester</span>
                <input
                  type="text"
                  value={semesterLabel}
                  onChange={(e) => setSemesterLabel(e.target.value)}
                  placeholder="2025/2026 · First Semester"
                  maxLength={80}
                />
              </label>
            </div>

            <label className="field">
              <span>Details</span>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Explain the missing score, grading discrepancy, or registration issue…"
                minLength={10}
                maxLength={2000}
                required
              />
            </label>

            <div className="meeting-form-actions">
              <button
                type="button"
                className="ghost-button"
                onClick={() => setComposerOpen(false)}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="primary-button"
                disabled={submittingComplaint}
              >
                <Icon name="send" size={14} />
                <span>{submittingComplaint ? 'Submitting…' : 'Submit ticket'}</span>
              </button>
            </div>
          </form>
        ) : null}

        <div className="modal-tabs" role="tablist" aria-label="Filter complaint tickets">
          <button
            type="button"
            role="tab"
            aria-selected={complaintFilter === 'all'}
            className={complaintFilter === 'all' ? 'active' : ''}
            onClick={() => setComplaintFilter('all')}
          >
            All ({complaints.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={complaintFilter === 'open'}
            className={complaintFilter === 'open' ? 'active' : ''}
            onClick={() => setComplaintFilter('open')}
          >
            Open ({complaints.filter((c) => c.status === 'open').length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={complaintFilter === 'in_review'}
            className={complaintFilter === 'in_review' ? 'active' : ''}
            onClick={() => setComplaintFilter('in_review')}
          >
            In Review ({complaints.filter((c) => c.status === 'in_review').length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={complaintFilter === 'resolved'}
            className={complaintFilter === 'resolved' ? 'active' : ''}
            onClick={() => setComplaintFilter('resolved')}
          >
            Resolved (
            {complaints.filter((c) => c.status === 'resolved' || c.status === 'closed').length}
            )
          </button>
        </div>

        {filteredComplaints.length === 0 ? (
          <div className="empty-state">
            <Icon name="checkCircle" size={20} />
            <span>
              {isStaff
                ? 'No academic complaints match this status in your scope.'
                : 'No complaints logged yet.'}
            </span>
          </div>
        ) : (
          <div className="complaints-list">
            {filteredComplaints.map((c) => (
              <div key={c.id} className="complaint-card">
                <div className="meeting-card-top">
                  <div>
                    <strong>{c.subject}</strong>
                    <div className="complaint-meta-line">
                      <span>{formatCategoryLabel(c.category)}</span>
                      {c.course_code ? <span className="mono">{c.course_code}</span> : null}
                      {c.semester_label ? <span>{c.semester_label}</span> : null}
                      {isStaff ? (
                        <span className="mono">
                          {c.student_name}
                          {c.student_matric ? ` (${c.student_matric})` : ''}
                          {c.student_level ? ` · ${c.student_level}L` : ''}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <span className={`meeting-status ${complaintStatusClass(c.status)}`}>
                    {c.status.replace(/_/g, ' ')}
                  </span>
                </div>

                <p className="meeting-agenda">{c.description}</p>

                {c.resolution_note ? (
                  <p className="meeting-note">
                    <strong>Resolution{c.resolved_by_name ? ` (${c.resolved_by_name})` : ''}:</strong>{' '}
                    {c.resolution_note}
                  </p>
                ) : null}

                {isStaff ? (
                  editingComplaintId === c.id ? (
                    <div className="meeting-reschedule-box">
                      <div className="meeting-form-row">
                        <label className="field">
                          <span>Status</span>
                          <select
                            value={nextStatus}
                            onChange={(e) =>
                              setNextStatus(e.target.value as ComplaintStatus)
                            }
                          >
                            <option value="open">Open</option>
                            <option value="in_review">In Review</option>
                            <option value="resolved">Resolved</option>
                            <option value="closed">Closed</option>
                          </select>
                        </label>
                        <label className="field">
                          <span>Resolution note</span>
                          <input
                            type="text"
                            value={resolutionNote}
                            onChange={(e) => setResolutionNote(e.target.value)}
                            placeholder="Action taken or guidance for student…"
                            maxLength={1500}
                          />
                        </label>
                      </div>
                      <div className="meeting-actions-row">
                        <button
                          type="button"
                          className="ghost-button"
                          onClick={() => setEditingComplaintId(null)}
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          className="primary-button"
                          disabled={updatingComplaint}
                          onClick={() => updateComplaintStatus(c.id)}
                        >
                          {updatingComplaint ? 'Saving…' : 'Save status'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="meeting-actions-row">
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => {
                          setEditingComplaintId(c.id);
                          setNextStatus(c.status === 'open' ? 'in_review' : c.status);
                          setResolutionNote(c.resolution_note ?? '');
                        }}
                      >
                        Update ticket
                      </button>
                    </div>
                  )
                ) : null}
              </div>
            ))}
          </div>
        )}
      </article>

      {/* Right: Adviser Remarks & Recommended Interventions */}
      <article className="card panel" id="remarks">
        <div className="panel-header">
          <div className="panel-title-wrap">
            <div className="panel-icon">
              <Icon name="book" size={18} />
            </div>
            <div>
              <h2 className="panel-title">Adviser remarks &amp; interventions</h2>
              <p className="panel-copy">
                {isStaff
                  ? 'Record official advising interventions, carryover plans, and commendations.'
                  : 'Official academic recommendations and follow-up plans from your advisors.'}
              </p>
            </div>
          </div>

          {isStaff && students.length > 0 ? (
            <button
              type="button"
              className={remarkComposerOpen ? 'ghost-button' : 'primary-button'}
              onClick={() => {
                setRemarkComposerOpen((prev) => !prev);
                setRemarkNotice(null);
              }}
            >
              <Icon name={remarkComposerOpen ? 'x' : 'plus'} size={14} />
              <span>{remarkComposerOpen ? 'Close' : 'Log remark'}</span>
            </button>
          ) : null}
        </div>

        {remarkNotice ? (
          <div
            className={`notice ${remarkNotice.type === 'error' ? 'error' : ''}`}
            role="status"
            style={{ marginBottom: 14, marginTop: 0 }}
          >
            <Icon
              name={remarkNotice.type === 'error' ? 'alert' : 'checkCircle'}
              size={16}
            />
            <span>{remarkNotice.text}</span>
          </div>
        ) : null}

        {isStaff && remarkComposerOpen && students.length > 0 ? (
          <form className="meeting-form" onSubmit={submitRemark}>
            <div className="meeting-form-row">
              <label className="field">
                <span>Student</span>
                <select
                  value={remarkStudentId}
                  onChange={(e) => setRemarkStudentId(e.target.value)}
                  required
                >
                  {students.map((s) => (
                    <option key={s.user_id} value={s.user_id}>
                      {s.full_name} ({s.matric_no})
                      {s.cgpa !== null ? ` · ${s.cgpa.toFixed(2)}` : ''}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span>Intervention type</span>
                <select
                  value={interventionType}
                  onChange={(e) =>
                    setInterventionType(e.target.value as InterventionType)
                  }
                >
                  {INTERVENTION_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="meeting-form-row">
              <label className="field">
                <span>Session</span>
                <input
                  type="text"
                  value={remarkSession}
                  onChange={(e) => setRemarkSession(e.target.value)}
                  pattern="\d{4}/\d{4}"
                  placeholder="2025/2026"
                />
              </label>

              <label className="field">
                <span>Semester</span>
                <select
                  value={remarkSemester}
                  onChange={(e) =>
                    setRemarkSemester(e.target.value === '2' ? 2 : 1)
                  }
                >
                  <option value={1}>First Semester</option>
                  <option value={2}>Second Semester</option>
                </select>
              </label>
            </div>

            <label className="field">
              <span>Remark &amp; recommended action</span>
              <textarea
                rows={3}
                value={remarkText}
                onChange={(e) => setRemarkText(e.target.value)}
                placeholder="Document academic progress advice, carryover registration limits, or commendation…"
                minLength={6}
                maxLength={1500}
                required
              />
            </label>

            <div className="meeting-form-actions">
              <button
                type="button"
                className="ghost-button"
                onClick={() => setRemarkComposerOpen(false)}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="primary-button"
                disabled={submittingRemark}
              >
                <Icon name="checkCircle" size={14} />
                <span>{submittingRemark ? 'Saving…' : 'Save remark'}</span>
              </button>
            </div>
          </form>
        ) : null}

        {remarks.length === 0 ? (
          <div className="empty-state">
            <Icon name="book" size={20} />
            <span>
              {isStaff
                ? 'No adviser remarks recorded for students in your scope yet.'
                : 'No adviser remarks recorded for your profile yet.'}
            </span>
          </div>
        ) : (
          <div className="remarks-list">
            {remarks.map((r) => (
              <div key={r.id} className="remark-card">
                <div className="meeting-card-top">
                  <div>
                    <strong>{formatInterventionLabel(r.intervention_type)}</strong>
                    <div className="complaint-meta-line">
                      <span>By {r.author_name}</span>
                      {isStaff ? (
                        <span className="mono">
                          For {r.student_name}
                          {r.student_matric ? ` (${r.student_matric})` : ''}
                        </span>
                      ) : null}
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
        )}
      </article>
    </section>
  );
}
