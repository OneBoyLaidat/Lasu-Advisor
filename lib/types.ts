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

export type StaffMemberRecord = {
  id: string;
  full_name: string;
  email: string;
  staff_id: string;
  role: Exclude<Role, 'student'>;
  department_id: string | null;
  department_name: string | null;
  faculty_id: string | null;
  faculty_name: string | null;
  created_at: string;
};

