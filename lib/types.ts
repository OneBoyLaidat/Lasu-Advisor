export type Role = 'student' | 'lecturer' | 'hod' | 'dean' | 'admin';
export type Profile = { id: string; full_name: string; role: Role; email: string | null; department: string | null; faculty: string | null; matric_no: string | null; staff_id: string | null; level: string | null; admission_session: string | null };
export type CourseInput = { code: string; title?: string; units: number; score: number; semester: string };
