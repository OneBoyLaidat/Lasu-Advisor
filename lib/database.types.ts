/** Application-facing Supabase types. Regenerate from the deployed project when its reference is available. */
export type Role = 'student' | 'lecturer' | 'hod' | 'dean' | 'admin';
type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];
type Table<Row, Insert = Row, Update = Partial<Insert>> = { Row: Row; Insert: Insert; Update: Update; Relationships: [] };
type ProfileRow = {
  id: string;
  full_name: string;
  role: Role;
  email: string | null;
  department_id: string | null;
  faculty_id: string | null;
  staff_id: string | null;
  created_at: string;
  updated_at: string;
};
type DepartmentRow = { id: string; faculty_id: string; name: string; code: string; created_at: string };
type AdviserAssignmentRow = {
  id: string;
  lecturer_id: string;
  department_id: string;
  programme: string;
  admission_session: string;
  level: number;
  starts_at: string;
  ends_at: string | null;
};
type PasswordResetRequestRow = {
  id: string;
  user_id: string | null;
  account_type: 'student' | 'staff';
  identifier: string;
  note: string | null;
  status: 'pending' | 'completed' | 'dismissed';
  created_at: string;
  resolved_by: string | null;
  resolved_at: string | null;
};
type ChatRow = {
  id: string;
  student_id: string;
  advisor_id: string;
  chat_kind?: 'student_advisor' | 'staff';
  status: 'active' | 'archived';
  archived_at: string | null;
  archived_reason: string | null;
  created_at: string;
  updated_at: string;
};
type NotificationRow = {
  id: string;
  user_id: string;
  kind: 'advisor_reassigned' | 'message' | 'result' | 'meeting' | 'system';
  title: string;
  body: string;
  href: string | null;
  read_at: string | null;
  metadata: Json;
  created_at: string;
};
type AdvisingMeetingRow = {
  id: string;
  student_id: string;
  advisor_id: string;
  requested_by: string;
  title: string;
  agenda: string | null;
  meeting_mode: 'in_person' | 'virtual';
  location_or_link: string | null;
  scheduled_for: string;
  duration_minutes: number;
  status: 'requested' | 'confirmed' | 'rescheduled' | 'completed' | 'cancelled';
  response_note: string | null;
  target_type?: 'individual' | 'department';
  department_id?: string | null;
  target_level?: number | null;
  batch_id?: string | null;
  created_at: string;
  updated_at: string;
};
type DepartmentClassRow = {
  id: string;
  department_id: string;
  level: number;
  is_active: boolean;
  created_at: string;
};
type ResultScanRow = {
  id: string;
  student_id: string;
  submission_id: string | null;
  document_name: string;
  extracted_matric_no: string;
  matric_matched: boolean;
  validation_status: 'verified' | 'matric_mismatch' | 'fault_detected' | 'invalid';
  computed_gpa: number | null;
  fault_flags: Json;
  anomalies: string[];
  notifications_dispatched: boolean;
  created_at: string;
};
type ResultSubmissionRow = {
  id: string;
  student_id: string;
  term_id: string | null;
  document_name: string;
  storage_path: string | null;
  ocr_matric_no: string;
  ocr_text: string;
  status: 'verified' | 'submitted' | 'reviewed' | 'rejected';
  session?: string | null;
  semester?: number | null;
  level?: number | null;
  submitted_at: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
};
type StudentComplaintRow = {
  id: string;
  student_id: string;
  department_id: string | null;
  advisor_id: string | null;
  category:
    | 'academic_grading'
    | 'missing_result'
    | 'course_registration'
    | 'adviser_reassignment'
    | 'welfare_general';
  subject: string;
  description: string;
  semester_label: string | null;
  course_code: string | null;
  status: 'open' | 'in_review' | 'resolved' | 'closed';
  resolution_note: string | null;
  resolved_by: string | null;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
};
type AdviserRemarkRow = {
  id: string;
  student_id: string;
  author_id: string;
  intervention_type:
    | 'carryover_retake'
    | 'recovery_meeting'
    | 'workload_adjustment'
    | 'missing_result_follow_up'
    | 'commendation'
    | 'general_guidance';
  remark: string;
  session: string | null;
  semester: number | null;
  created_at: string;
};
type ResultCourseRow = {
  id: string;
  submission_id: string;
  course_id: string | null;
  course_code: string;
  course_title: string | null;
  units: number;
  score: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'E' | 'F';
  grade_point: number;
};

export type Database = {
  public: {
    Tables: {
      profiles: Table<
        ProfileRow,
        Omit<ProfileRow, 'created_at' | 'updated_at'> & { created_at?: string; updated_at?: string }
      >;
      departments: Table<
        DepartmentRow,
        Omit<DepartmentRow, 'id' | 'created_at'> & { id?: string; created_at?: string }
      >;
      department_classes: Table<
        DepartmentClassRow,
        Omit<DepartmentClassRow, 'id' | 'created_at' | 'is_active'> & {
          id?: string;
          is_active?: boolean;
          created_at?: string;
        }
      >;
      adviser_assignments: Table<
        AdviserAssignmentRow,
        Omit<AdviserAssignmentRow, 'id' | 'starts_at' | 'ends_at'> & {
          id?: string;
          starts_at?: string;
          ends_at?: string | null;
        }
      >;
      chats: Table<
        ChatRow,
        Omit<ChatRow, 'id' | 'created_at' | 'updated_at' | 'archived_at' | 'archived_reason'> & {
          id?: string;
          archived_at?: string | null;
          archived_reason?: string | null;
          created_at?: string;
          updated_at?: string;
        }
      >;
      notifications: Table<
        NotificationRow,
        Omit<NotificationRow, 'id' | 'created_at' | 'read_at'> & {
          id?: string;
          read_at?: string | null;
          created_at?: string;
        }
      >;
      advising_meetings: Table<
        AdvisingMeetingRow,
        Omit<
          AdvisingMeetingRow,
          | 'id'
          | 'created_at'
          | 'updated_at'
          | 'response_note'
          | 'location_or_link'
          | 'agenda'
        > & {
          id?: string;
          agenda?: string | null;
          location_or_link?: string | null;
          response_note?: string | null;
          created_at?: string;
          updated_at?: string;
        }
      >;
      student_complaints: Table<
        StudentComplaintRow,
        Omit<
          StudentComplaintRow,
          | 'id'
          | 'status'
          | 'resolution_note'
          | 'resolved_by'
          | 'resolved_at'
          | 'created_at'
          | 'updated_at'
        > & {
          id?: string;
          status?: 'open' | 'in_review' | 'resolved' | 'closed';
          resolution_note?: string | null;
          resolved_by?: string | null;
          resolved_at?: string | null;
          created_at?: string;
          updated_at?: string;
        }
      >;
      adviser_remarks: Table<
        AdviserRemarkRow,
        Omit<AdviserRemarkRow, 'id' | 'created_at'> & {
          id?: string;
          created_at?: string;
        }
      >;
      messages: Table<
        {
          id: string;
          chat_id?: string | null;
          sender_id: string;
          recipient_id: string;
          body: string;
          created_at: string;
          read_at: string | null;
        },
        {
          id?: string;
          chat_id?: string | null;
          sender_id: string;
          recipient_id: string;
          body: string;
          created_at?: string;
          read_at?: string | null;
        }
      >;
      result_scans: Table<
        ResultScanRow,
        Omit<ResultScanRow, 'id' | 'created_at'> & { id?: string; created_at?: string }
      >;
      result_submissions: Table<
        ResultSubmissionRow,
        Omit<ResultSubmissionRow, 'id' | 'submitted_at' | 'reviewed_by' | 'reviewed_at' | 'storage_path' | 'term_id'> & {
          id?: string;
          term_id?: string | null;
          storage_path?: string | null;
          submitted_at?: string;
          reviewed_by?: string | null;
          reviewed_at?: string | null;
        }
      >;
      result_courses: Table<
        ResultCourseRow,
        Omit<ResultCourseRow, 'id' | 'course_id'> & { id?: string; course_id?: string | null }
      >;
      student_profiles: Table<
        {
          user_id: string;
          matric_no: string;
          programme: string;
          level: number;
          admission_session: string;
          entry_mode: 'utme' | 'direct_entry';
          assigned_advisor_id?: string | null;
          required_credits?: number;
        },
        {
          user_id: string;
          matric_no: string;
          programme: string;
          level: number;
          admission_session: string;
          entry_mode?: 'utme' | 'direct_entry';
          assigned_advisor_id?: string | null;
          required_credits?: number;
        }
      >;
      account_recovery: Table<{
        user_id: string;
        security_question: string;
        security_answer_hash: string;
        updated_at: string;
      }>;
      password_reset_requests: Table<
        PasswordResetRequestRow,
        Omit<PasswordResetRequestRow, 'id' | 'created_at' | 'resolved_by' | 'resolved_at'> & {
          id?: string;
        }
      >;
      faculties: Table<
        { id: string; name: string; created_at: string },
        { id?: string; name: string; created_at?: string }
      >;
      academic_terms: Table<
        { id: string; session: string; semester: number; is_active: boolean },
        { id?: string; session: string; semester: number; is_active?: boolean }
      >;
      courses: Table<{ id: string; department_id: string; code: string; title: string; units: number }>;
      curriculum_courses: Table<{ id: string; course_id: string }>;
      audit_events: Table<
        { id: number; actor_id?: string | null; action: string; entity_type?: string; entity_id?: string | null; metadata?: Json; created_at?: string },
        { actor_id?: string | null; action: string; entity_type: string; entity_id?: string | null; metadata?: Json }
      >;
    };
    Views: Record<string, never>;
    Functions: {
      check_matric_available: { Args: { target_matric: string }; Returns: boolean };
      ensure_student_profile: { Args: Record<string, never>; Returns: boolean };
      set_security_question: { Args: { question: string; answer: string }; Returns: undefined };
      assign_cohort_advisor: {
        Args: {
          target_level: number;
          new_advisor_id: string;
          admission_session?: string | null;
          reason?: string;
        };
        Returns: number;
      };
      reassign_student_advisor: {
        Args: { target_student_id: string; new_advisor_id: string; reason?: string };
        Returns: string;
      };
      dashboard_summary: { Args: Record<string, never>; Returns: Json };
      my_messages: {
        Args: Record<string, never>;
        Returns: Array<{ id: string; sender_name: string; body: string; created_at: string; read_at: string | null }>;
      };
      send_message: { Args: { recipient: string; body: string }; Returns: string };
      submit_ocr_result: { Args: { ocr_text: string; document_name: string; term_id?: string | null }; Returns: string };
    };
    Enums: { advisor_role: Role; result_status: 'verified' | 'submitted' | 'reviewed' | 'rejected' };
    CompositeTypes: Record<string, never>;
  };
};
