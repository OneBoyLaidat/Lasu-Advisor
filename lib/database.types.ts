/** Application-facing Supabase types. Regenerate from the deployed project when its reference is available. */
export type Role = 'student' | 'lecturer' | 'hod' | 'dean' | 'admin';
type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];
type Table<Row, Insert = Row, Update = Partial<Insert>> = { Row: Row; Insert: Insert; Update: Update; Relationships: [] };
type ProfileRow = { id: string; full_name: string; role: Role; email: string | null; department_id: string | null; faculty_id: string | null; staff_id: string | null; created_at: string; updated_at: string };
type DepartmentRow = { id: string; faculty_id: string; name: string; code: string; created_at: string };
type AdviserAssignmentRow = { id: string; lecturer_id: string; department_id: string; programme: string; admission_session: string; level: number; starts_at: string; ends_at: string | null };
type PasswordResetRequestRow = { id: string; user_id: string | null; account_type: 'student' | 'staff'; identifier: string; note: string | null; status: 'pending' | 'completed' | 'dismissed'; created_at: string; resolved_by: string | null; resolved_at: string | null };
export type Database = { public: { Tables: {
  profiles: Table<ProfileRow, Omit<ProfileRow, 'created_at' | 'updated_at'> & { created_at?: string; updated_at?: string }>;
  departments: Table<DepartmentRow>;
  adviser_assignments: Table<AdviserAssignmentRow, Omit<AdviserAssignmentRow, 'id' | 'starts_at' | 'ends_at'> & { id?: string; starts_at?: string; ends_at?: string | null }>;
  messages: Table<{ id: string; sender_id: string; recipient_id: string; body: string; created_at: string; read_at: string | null }>;
  result_submissions: Table<{ id: string; student_id: string; submitted_at: string }>;
  result_courses: Table<{ id: string; submission_id: string }>;
  student_profiles: Table<{ user_id: string; matric_no: string; programme: string; level: number; admission_session: string; entry_mode: 'utme' | 'direct_entry' }>;
  account_recovery: Table<{ user_id: string; security_question: string; security_answer_hash: string; updated_at: string }>;
  password_reset_requests: Table<PasswordResetRequestRow, Omit<PasswordResetRequestRow, 'id' | 'created_at' | 'resolved_by' | 'resolved_at'> & { id?: string }>;
  faculties: Table<{ id: string; name: string; created_at: string }>;
  academic_terms: Table<{ id: string; session: string; semester: number; is_active: boolean }>;
  courses: Table<{ id: string; department_id: string; code: string; title: string; units: number }>;
  curriculum_courses: Table<{ id: string; course_id: string }>;
  audit_events: Table<{ id: number; action: string }>;
}; Views: Record<string, never>; Functions: {
  check_matric_available: { Args: { target_matric: string }; Returns: boolean };
  ensure_student_profile: { Args: Record<string, never>; Returns: boolean };
  set_security_question: { Args: { question: string; answer: string }; Returns: undefined };
  dashboard_summary: { Args: Record<string, never>; Returns: Json };
  my_messages: { Args: Record<string, never>; Returns: Array<{ id: string; sender_name: string; body: string; created_at: string; read_at: string | null }> };
  send_message: { Args: { recipient: string; body: string }; Returns: string };
  submit_ocr_result: { Args: { ocr_text: string; document_name: string; term_id?: string | null }; Returns: string };
}; Enums: { advisor_role: Role; result_status: 'verified' | 'submitted' | 'reviewed' | 'rejected' }; CompositeTypes: Record<string, never> } };
