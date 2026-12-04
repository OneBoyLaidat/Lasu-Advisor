export type Role = 'student' | 'lecturer' | 'hod' | 'dean' | 'admin';
export type EntryMode = 'utme' | 'direct_entry';

export type AdvisorSummary = {
  name: string;
  staff_id: string | null;
  department: string | null;
  faculty: string | null;
  role_label: string;
  email: string | null;
};

export type CohortAssignmentSummary = {
  programme: string;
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
  access_code: string;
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
};

export type NotificationItem = {
  id: string;
  kind: 'advisor_reassigned' | 'message' | 'result' | 'system';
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
  total_units: number;
  passed_units: number;
  courses_passed: number;
  carryovers: number;
  courses: ResultCourseRow[];
};

export type StudentAcademicOverview = {
  cgpa: number | null;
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
  matric_no: string;
  full_name: string;
  programme: string;
  level: number;
  admission_session: string;
  cgpa: number | null;
  credits_earned: number;
  credits_required: number;
  courses_passed: number;
  carryovers: number;
  submissions_count: number;
  semesters: SemesterBreakdown[];
};
