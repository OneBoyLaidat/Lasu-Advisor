export type DemoProfileKey =
  | 'student'
  | 'student_at_risk'
  | 'student_unassigned'
  | 'student_400'
  | 'student_swe'
  | 'student_das'
  | 'lecturer'
  | 'lecturer_unassigned'
  | 'lecturer_swe'
  | 'hod'
  | 'hod_swe'
  | 'hod_cyb'
  | 'hod_das'
  | 'hod_ict'
  | 'dean'
  | 'admin';

export type DemoProfileGroup = 'students' | 'lecturers' | 'hods' | 'leadership';

export const DEMO_PROFILES: ReadonlyArray<{
  key: DemoProfileKey;
  group: DemoProfileGroup;
  label: string;
  roleBadge: string;
  subtitle: string;
}> = [
  {
    key: 'dean',
    group: 'leadership',
    label: 'Prof. Ifeoma Adeyemi',
    roleBadge: 'Faculty Dean',
    subtitle: 'All 5 departments · Drill-down',
  },
  {
    key: 'admin',
    group: 'leadership',
    label: 'LASU Administrator',
    roleBadge: 'Admin',
    subtitle: 'Hierarchy & staff provisioning',
  },
  {
    key: 'hod',
    group: 'hods',
    label: 'Dr. Chinedu Okafor',
    roleBadge: 'HOD · CSC',
    subtitle: 'Computer Science dept only',
  },
  {
    key: 'hod_swe',
    group: 'hods',
    label: 'Dr. Babatunde Adesina',
    roleBadge: 'HOD · SWE',
    subtitle: 'Software Engineering dept only',
  },
  {
    key: 'hod_cyb',
    group: 'hods',
    label: 'Dr. Ngozi Eze',
    roleBadge: 'HOD · CYB',
    subtitle: 'Cybersecurity dept only',
  },
  {
    key: 'hod_das',
    group: 'hods',
    label: 'Dr. Musa Abdullahi',
    roleBadge: 'HOD · DAS',
    subtitle: 'Data Science dept only',
  },
  {
    key: 'hod_ict',
    group: 'hods',
    label: 'Dr. Kemi Adeola',
    roleBadge: 'HOD · ICT',
    subtitle: 'ICT dept only',
  },
  {
    key: 'lecturer',
    group: 'lecturers',
    label: 'Dr. Amina Bello',
    roleBadge: 'Advisor · CSC 300L',
    subtitle: 'Assigned 300L CSC cohort',
  },
  {
    key: 'lecturer_unassigned',
    group: 'lecturers',
    label: 'Mrs. Folake Ogunleye',
    roleBadge: 'Lecturer · CSC',
    subtitle: '0 active cohort assignments',
  },
  {
    key: 'lecturer_swe',
    group: 'lecturers',
    label: 'Dr. Toluwani Akinola',
    roleBadge: 'Advisor · SWE 200L',
    subtitle: 'Assigned 200L SWE cohort',
  },
  {
    key: 'student',
    group: 'students',
    label: 'Tunde Adewale',
    roleBadge: 'CSC · 300L',
    subtitle: 'Good standing · Assigned advisor',
  },
  {
    key: 'student_at_risk',
    group: 'students',
    label: 'Zainab Lawal',
    roleBadge: 'CSC · 300L Risk',
    subtitle: 'CGPA < 2.40 · Carryover alert',
  },
  {
    key: 'student_unassigned',
    group: 'students',
    label: 'Sadiq Abubakar',
    roleBadge: 'CSC · 200L',
    subtitle: 'Unassigned 200L cohort',
  },
  {
    key: 'student_400',
    group: 'students',
    label: 'Chisom Okafor',
    roleBadge: 'CSC · 400L DE',
    subtitle: 'Graduating 400L cohort',
  },
  {
    key: 'student_swe',
    group: 'students',
    label: 'Damilare Ogunbiyi',
    roleBadge: 'SWE · 200L',
    subtitle: 'SWE assigned advisor',
  },
  {
    key: 'student_das',
    group: 'students',
    label: 'Aisha Mohammed',
    roleBadge: 'DAS · 200L Risk',
    subtitle: 'DAS at-risk · Assigned advisor',
  },
];
