export type DemoProfileKey =
  | 'student'
  | 'student_at_risk'
  | 'student_unassigned'
  | 'student_400'
  | 'lecturer'
  | 'lecturer_unassigned'
  | 'hod'
  | 'dean'
  | 'admin';

export const DEMO_PROFILES: ReadonlyArray<{
  key: DemoProfileKey;
  label: string;
  roleBadge: string;
  subtitle: string;
}> = [
  {
    key: 'student',
    label: 'Tunde Adewale',
    roleBadge: 'Student · 300L',
    subtitle: 'Good standing · Assigned advisor',
  },
  {
    key: 'student_at_risk',
    label: 'Zainab Lawal',
    roleBadge: 'Student · 300L Risk',
    subtitle: 'CGPA < 2.40 · Carryover alert',
  },
  {
    key: 'student_unassigned',
    label: 'Sadiq Abubakar',
    roleBadge: 'Student · 200L',
    subtitle: 'Unassigned cohort state',
  },
  {
    key: 'student_400',
    label: 'Chisom Okafor',
    roleBadge: 'Student · 400L DE',
    subtitle: 'Graduating 400L cohort',
  },
  {
    key: 'lecturer',
    label: 'Dr. Amina Bello',
    roleBadge: 'Level Advisor · 300L',
    subtitle: 'Assigned 300L cohort',
  },
  {
    key: 'lecturer_unassigned',
    label: 'Mrs. Folake Ogunleye',
    roleBadge: 'Lecturer · Unassigned',
    subtitle: '0 active level assignments',
  },
  {
    key: 'hod',
    label: 'Dr. Chinedu Okafor',
    roleBadge: 'HOD · CSC',
    subtitle: 'Cohort allocation & pass rates',
  },
  {
    key: 'dean',
    label: 'Prof. Ifeoma Adeyemi',
    roleBadge: 'Faculty Dean',
    subtitle: 'Faculty of Science oversight',
  },
  {
    key: 'admin',
    label: 'LASU Administrator',
    roleBadge: 'Admin',
    subtitle: 'Hierarchy & staff provisioning',
  },
];
