export type Role = 'student' | 'lecturer' | 'hod' | 'dean' | 'admin';
export type EntryMode = 'utme' | 'direct_entry';

export type DegreeClassification =
  | 'First Class'
  | 'Second Class Upper'
  | 'Second Class Lower'
  | 'Third Class'
  | 'Pass / Probation'
  | 'Unclassified';

export type TrendDirection = 'up' | 'down' | 'flat' | 'none';

export type AcademicTrendLabel =
  | 'Rapid decline'
  | 'Declining performance'
  | 'Improvement'
  | 'Excellent performance'
  | 'Steady'
  | 'Awaiting history';

export type AcademicTrendSeverity = 'danger' | 'warning' | 'brand' | 'neutral';

export type AdvisorSummary = {
  id?: string;
  name: string;
  staff_id: string | null;
  department: string | null;
  faculty: string | null;
  role_label: string;
  email: string | null;
};

export type CohortAssignmentSummary = {
  programme?: string;
  admission_session: string;
  level: number;
  student_count: number;
};

export type Profile = {
  full_name: string;
  role: Role;
  email: string | null;
  department: string | null;
  faculty: string | null;
  matric_no: string | null;
  staff_id: string | null;
  level: string | null;
  admission_session: string | null;
  entry_mode?: EntryMode | null;
  required_credits: number;
  assigned_advisor?: AdvisorSummary | null;
  assigned_cohorts?: CohortAssignmentSummary[];
  assigned_students_count?: number;
};

export type CourseInput = {
  code: string;
  title?: string;
  units: number;
  score: number;
  semester: string;
  session?: string;
};

export type KpiCard = {
  label: string;
  value: string | number;
  note: string;
  icon: 'award' | 'book' | 'alert' | 'users' | 'shield' | 'fileText' | 'lock' | 'graduation';
  tone?: 'default' | 'brand' | 'warning' | 'danger';
  badge?: string | null;
  delta?: string | null;
  deltaTone?: 'up' | 'down' | 'flat';
};

export type NotificationItem = {
  id: string;
  kind: 'advisor_reassigned' | 'message' | 'result' | 'meeting' | 'system';
  title: string;
  body: string;
  href: string | null;
  read_at: string | null;
  created_at: string;
};

export type ChatMessage = {
  id: string;
  chat_id: string;
  body: string;
  created_at: string;
  read_at: string | null;
  is_mine: boolean;
  sender_name: string;
};

export type ChatThread = {
  id: string;
  status: 'active' | 'archived';
  archived_at: string | null;
  archived_reason: string | null;
  updated_at: string;
  unread_count: number;
  partner: {
    user_id: string;
    name: string;
    role: Role;
    role_label: string;
    identifier: string | null;
    department: string | null;
    faculty: string | null;
    level: string | null;
    admission_session: string | null;
    email: string | null;
  };
  last_message: {
    body: string;
    created_at: string;
    is_mine: boolean;
  } | null;
  messages: ChatMessage[];
};

export type ResultCourseRow = {
  id: string;
  course_code: string;
  course_title: string;
  units: number;
  score: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'E' | 'F';
  grade_point: number;
  passed: boolean;
  session: string;
  semester: 1 | 2;
};

export type SemesterBreakdown = {
  key: string;
  session: string;
  semester: 1 | 2;
  label: string;
  gpa: number;
  gpa_delta: number | null;
  total_units: number;
  passed_units: number;
  courses_passed: number;
  carryovers: number;
  courses: ResultCourseRow[];
};

export type StudentAcademicOverview = {
  cgpa: number | null;
  previous_cgpa: number | null;
  cgpa_delta: number | null;
  cgpa_trend: TrendDirection;
  trend_label: AcademicTrendLabel;
  trend_severity: AcademicTrendSeverity;
  trend_summary: string;
  degree_class: DegreeClassification;
  is_at_risk: boolean;
  last_semester_gpa: number | null;
  last_semester_label: string | null;
  last_semester_gpa_delta: number | null;
  credits_earned: number;
  credits_attempted: number;
  credits_required: number;
  courses_passed: number;
  carryover_count: number;
  carryover_courses: ResultCourseRow[];
  semesters: SemesterBreakdown[];
  submissions: Array<{
    id: string;
    document_name: string;
    session: string;
    semester: 1 | 2;
    status: string;
    submitted_at: string;
    course_count: number;
  }>;
};

export type CohortStudentResultSummary = {
  user_id: string;
  matric_no: string;
  full_name: string;
  programme: string;
  level: number;
  admission_session: string;
  cgpa: number | null;
  cgpa_delta: number | null;
  cgpa_trend: TrendDirection;
  trend_label: AcademicTrendLabel;
  trend_severity: AcademicTrendSeverity;
  trend_summary: string;
  degree_class: DegreeClassification;
  is_at_risk: boolean;
  last_semester_gpa: number | null;
  credits_earned: number;
  credits_required: number;
  courses_passed: number;
  carryovers: number;
  submissions_count: number;
  semesters: SemesterBreakdown[];
};

export type AtRiskStudentAlert = {
  user_id: string;
  full_name: string;
  matric_no: string;
  programme: string;
  level: number;
  cgpa: number;
  cgpa_delta: number | null;
  degree_class: DegreeClassification;
  carryovers: number;
  last_semester_gpa: number | null;
};

export type MeetingMode = 'in_person' | 'virtual';

export type MeetingStatus =
  | 'requested'
  | 'confirmed'
  | 'rescheduled'
  | 'completed'
  | 'cancelled';

export type AdvisingMeeting = {
  id: string;
  student_id: string;
  advisor_id: string;
  requested_by: string;
  title: string;
  agenda: string | null;
  meeting_mode: MeetingMode;
  location_or_link: string | null;
  scheduled_for: string;
  duration_minutes: number;
  status: MeetingStatus;
  response_note: string | null;
  target_type?: 'individual' | 'department';
  department_id?: string | null;
  department_name?: string | null;
  target_level?: number | null;
  batch_id?: string | null;
  recipient_count?: number;
  created_at: string;
  updated_at: string;
  student_name: string;
  student_matric: string | null;
  advisor_name: string;
  advisor_staff_id: string | null;
  is_requester: boolean;
};

export type AdvisingStudentOption = {
  user_id: string;
  full_name: string;
  matric_no: string;
  level: number;
  cgpa: number | null;
  is_at_risk: boolean;
  department_id?: string | null;
  department_name?: string | null;
};

export type ScopedDepartmentOption = {
  id: string;
  name: string;
  code: string;
  faculty_id: string;
  levels: number[];
  student_count: number;
};

export type CohortLevelRow = {
  level: number;
  student_count: number;
  admission_sessions: string[];
  current_advisor_id: string | null;
  current_advisor_name: string | null;
  current_advisor_staff_id: string | null;
};

export type CohortAdvisorOption = {
  id: string;
  staff_id: string;
  full_name: string;
  role: Role;
  email: string | null;
  department: string | null;
  assigned_levels: number[];
  assigned_students: number;
};

export type FacultyOption = {
  id: string;
  name: string;
};

export type DepartmentOption = {
  id: string;
  name: string;
  code: string;
  faculty_id: string;
};

export type DepartmentClassOption = {
  id: string;
  department_id: string;
  department_name: string;
  department_code: string;
  faculty_id: string;
  faculty_name: string;
  level: number;
  is_active: boolean;
  assigned_advisor_id: string | null;
  assigned_advisor_name: string | null;
  student_count: number;
};

export type StaffPositionFilter =
  | 'level_advisor'
  | 'unassigned_lecturer'
  | 'hod'
  | 'dean'
  | 'admin';

export type StaffMemberRecord = {
  id: string;
  full_name: string;
  email: string;
  staff_id: string;
  role: Exclude<Role, 'student'>;
  advisor_position: StaffPositionFilter;
  department_id: string | null;
  department_name: string | null;
  faculty_id: string | null;
  faculty_name: string | null;
  assigned_levels: number[];
  assigned_class_label: string;
  created_at: string;
};

export type AdminStatsSummary = {
  students: number;
  staff: number;
  deans: number;
  level_advisors: number;
  unassigned_lecturers: number;
  hods: number;
  admins: number;
  faculties: number;
  departments: number;
  classes: number;
};

export type DeanDashboardSummary = {
  faculty_id: string | null;
  faculty_name: string | null;
  department_count: number;
  total_level_advisors: number;
  assigned_classes: number;
  unassigned_classes: number;
  unassigned_lecturers: number;
  departments_without_advisor: number;
  departments_at_risk: number;
  total_students: number;
};

export type DeanDepartmentRiskRow = {
  department_id: string;
  department_name: string;
  department_code: string;
  student_count: number;
  graded_count: number;
  avg_cgpa: number | null;
  at_risk_count: number;
  carryover_total: number;
  lowest_cgpa: number | null;
  unassigned_levels: number[];
  risk_reasons: string[];
};

export type ResultScanFaultCode =
  | 'MATRIC_MISMATCH'
  | 'LOW_GPA'
  | 'LOW_CGPA'
  | 'CARRYOVER_COURSE'
  | 'WITHHELD_NOTICE'
  | 'INVALID_UNITS'
  | 'NO_COURSES_DETECTED';

export type ResultScanFault = {
  code: ResultScanFaultCode;
  severity: 'warning' | 'danger';
  message: string;
};

export type ResultScanLog = {
  id: string;
  document_name: string;
  extracted_matric_no: string;
  matric_matched: boolean;
  validation_status: 'verified' | 'matric_mismatch' | 'fault_detected' | 'invalid';
  computed_gpa: number | null;
  faults: ResultScanFault[];
  anomalies: string[];
  notifications_dispatched: boolean;
  created_at: string;
};

export type CoverageClassRow = {
  department_id: string;
  department_name: string;
  department_code: string;
  level: number;
  student_count: number;
  assigned: boolean;
  advisor_id: string | null;
  advisor_name: string | null;
  advisor_staff_id: string | null;
};

export type CoverageLecturerRow = {
  id: string;
  full_name: string;
  staff_id: string | null;
  email: string | null;
  department_id: string | null;
  department_name: string | null;
  assigned_levels: number[];
  assigned_students: number;
  is_assigned: boolean;
};

export type HodLecturerPerformanceRow = {
  id: string;
  full_name: string;
  staff_id: string;
  email: string | null;
  assigned_levels: number[];
  student_count: number;
  graded_students: number;
  courses_taken: number;
  courses_passed: number;
  pass_rate: number | null;
  avg_cgpa: number | null;
  at_risk_count: number;
};

export type ComplaintCategory =
  | 'academic_grading'
  | 'missing_result'
  | 'course_registration'
  | 'adviser_reassignment'
  | 'welfare_general';

export type ComplaintStatus = 'open' | 'in_review' | 'resolved' | 'closed';

export type StudentComplaint = {
  id: string;
  student_id: string;
  student_name: string;
  student_matric: string | null;
  student_level: number | null;
  department_id: string | null;
  department_name: string | null;
  advisor_id: string | null;
  advisor_name: string | null;
  category: ComplaintCategory;
  subject: string;
  description: string;
  semester_label: string | null;
  course_code: string | null;
  status: ComplaintStatus;
  resolution_note: string | null;
  resolved_by_name: string | null;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
};

export type InterventionType =
  | 'carryover_retake'
  | 'recovery_meeting'
  | 'workload_adjustment'
  | 'missing_result_follow_up'
  | 'commendation'
  | 'general_guidance';

export type AdviserRemark = {
  id: string;
  student_id: string;
  student_name: string;
  student_matric: string | null;
  author_id: string;
  author_name: string;
  author_role: Role;
  intervention_type: InterventionType;
  remark: string;
  session: string | null;
  semester: 1 | 2 | null;
  created_at: string;
};


