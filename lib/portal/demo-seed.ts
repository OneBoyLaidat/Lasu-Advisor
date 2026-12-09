import type { SupabaseClient } from '@supabase/supabase-js';
import { calculateGradeFromScore, COHORT_LEVELS } from '@/lib/academic';
import {
  DEMO_PROFILES,
  type DemoProfileKey,
} from '@/lib/demo-profiles';
import { studentAuthEmail } from '@/lib/identity';
import type { Database } from '@/lib/database.types';

export { DEMO_PROFILES, type DemoProfileKey };

type DeptCode = 'CSC' | 'SWE' | 'CYB' | 'DAS' | 'ICT';

const FACULTY_DEPARTMENTS: ReadonlyArray<{ code: DeptCode; name: string }> = [
  { code: 'CSC', name: 'Computer Science' },
  { code: 'SWE', name: 'Software Engineering' },
  { code: 'CYB', name: 'Cybersecurity' },
  { code: 'DAS', name: 'Data Science' },
  { code: 'ICT', name: 'Information and Communication Technology' },
];

export const DEMO_STAFF: ReadonlyArray<{
  key: string;
  fullName: string;
  email: string;
  staffId: string;
  role: 'lecturer' | 'hod' | 'dean' | 'admin';
  deptCode: DeptCode | null;
}> = [
  // CSC staff (preserves existing test emails & staff IDs)
  {
    key: 'lecturer',
    fullName: 'Dr. Amina Bello',
    email: 'lecturer.test@lasuadvisor.test',
    staffId: 'TEST/LECT/001',
    role: 'lecturer',
    deptCode: 'CSC',
  },
  {
    key: 'lecturer2',
    fullName: 'Dr. Ibrahim Musa',
    email: 'lecturer2.test@lasuadvisor.test',
    staffId: 'TEST/LECT/002',
    role: 'lecturer',
    deptCode: 'CSC',
  },
  {
    key: 'lecturer3',
    fullName: 'Mrs. Folake Ogunleye',
    email: 'lecturer3.test@lasuadvisor.test',
    staffId: 'TEST/LECT/003',
    role: 'lecturer',
    deptCode: 'CSC',
  },
  {
    key: 'lecturer4',
    fullName: 'Mr. Kehinde Balogun',
    email: 'lecturer4.test@lasuadvisor.test',
    staffId: 'TEST/LECT/004',
    role: 'lecturer',
    deptCode: 'CSC',
  },
  {
    key: 'hod',
    fullName: 'Dr. Chinedu Okafor',
    email: 'hod.test@lasuadvisor.test',
    staffId: 'TEST/HOD/001',
    role: 'hod',
    deptCode: 'CSC',
  },

  // SWE staff
  {
    key: 'hod_swe',
    fullName: 'Dr. Babatunde Adesina',
    email: 'hod.swe@lasuadvisor.test',
    staffId: 'TEST/HOD/SWE01',
    role: 'hod',
    deptCode: 'SWE',
  },
  {
    key: 'lecturer_swe',
    fullName: 'Dr. Toluwani Akinola',
    email: 'lecturer.swe@lasuadvisor.test',
    staffId: 'TEST/SWE/001',
    role: 'lecturer',
    deptCode: 'SWE',
  },
  {
    key: 'lecturer_swe_unassigned',
    fullName: 'Mr. Segun Fashola',
    email: 'lecturer2.swe@lasuadvisor.test',
    staffId: 'TEST/SWE/002',
    role: 'lecturer',
    deptCode: 'SWE',
  },

  // CYB staff
  {
    key: 'hod_cyb',
    fullName: 'Dr. Ngozi Eze',
    email: 'hod.cyb@lasuadvisor.test',
    staffId: 'TEST/HOD/CYB01',
    role: 'hod',
    deptCode: 'CYB',
  },
  {
    key: 'lecturer_cyb',
    fullName: 'Dr. Rukayat Sanni',
    email: 'lecturer.cyb@lasuadvisor.test',
    staffId: 'TEST/CYB/001',
    role: 'lecturer',
    deptCode: 'CYB',
  },
  {
    key: 'lecturer_cyb_unassigned',
    fullName: 'Mr. Victor Nwachukwu',
    email: 'lecturer2.cyb@lasuadvisor.test',
    staffId: 'TEST/CYB/002',
    role: 'lecturer',
    deptCode: 'CYB',
  },

  // DAS staff
  {
    key: 'hod_das',
    fullName: 'Dr. Musa Abdullahi',
    email: 'hod.das@lasuadvisor.test',
    staffId: 'TEST/HOD/DAS01',
    role: 'hod',
    deptCode: 'DAS',
  },
  {
    key: 'lecturer_das',
    fullName: 'Dr. Damilola Ojo',
    email: 'lecturer.das@lasuadvisor.test',
    staffId: 'TEST/DAS/001',
    role: 'lecturer',
    deptCode: 'DAS',
  },
  {
    key: 'lecturer_das_unassigned',
    fullName: 'Mrs. Halima Danjuma',
    email: 'lecturer2.das@lasuadvisor.test',
    staffId: 'TEST/DAS/002',
    role: 'lecturer',
    deptCode: 'DAS',
  },

  // ICT staff
  {
    key: 'hod_ict',
    fullName: 'Dr. Kemi Adeola',
    email: 'hod.ict@lasuadvisor.test',
    staffId: 'TEST/HOD/ICT01',
    role: 'hod',
    deptCode: 'ICT',
  },
  {
    key: 'lecturer_ict',
    fullName: 'Dr. Olumide Balogun',
    email: 'lecturer.ict@lasuadvisor.test',
    staffId: 'TEST/ICT/001',
    role: 'lecturer',
    deptCode: 'ICT',
  },
  {
    key: 'lecturer_ict_unassigned',
    fullName: 'Ms. Chioma Nwankwo',
    email: 'lecturer2.ict@lasuadvisor.test',
    staffId: 'TEST/ICT/002',
    role: 'lecturer',
    deptCode: 'ICT',
  },

  // Faculty Dean & Central Admin
  {
    key: 'dean',
    fullName: 'Prof. Ifeoma Adeyemi',
    email: 'dean.test@lasuadvisor.test',
    staffId: 'TEST/DEAN/001',
    role: 'dean',
    deptCode: null,
  },
  {
    key: 'admin',
    fullName: 'LASU Test Administrator',
    email: 'admin.test@lasuadvisor.test',
    staffId: 'TEST/ADMIN/001',
    role: 'admin',
    deptCode: null,
  },
];

export const DEMO_STUDENTS: ReadonlyArray<{
  key: string;
  fullName: string;
  matricNo: string;
  deptCode: DeptCode;
  level: number;
  admissionSession: string;
  entryMode: 'utme' | 'direct_entry';
  advisorKey: string | null;
  semesters: ReadonlyArray<{
    session: string;
    semester: 1 | 2;
    courses: ReadonlyArray<{ code: string; title: string; units: number; score: number }>;
  }>;
}> = [
  // Computer Science (CSC)
  {
    key: 'student',
    fullName: 'Tunde Adewale',
    matricNo: 'CSC/26/0001',
    deptCode: 'CSC',
    level: 300,
    admissionSession: '2024/2025',
    entryMode: 'utme',
    advisorKey: 'lecturer',
    semesters: [
      {
        session: '2024/2025',
        semester: 1,
        courses: [
          { code: 'CSC 201', title: 'Computer Programming I', units: 3, score: 66 },
          { code: 'CSC 203', title: 'Discrete Structures', units: 3, score: 62 },
          { code: 'GNS 201', title: 'Nigerian Peoples & Culture', units: 2, score: 68 },
        ],
      },
      {
        session: '2024/2025',
        semester: 2,
        courses: [
          { code: 'CSC 202', title: 'Computer Programming II', units: 3, score: 75 },
          { code: 'CSC 204', title: 'Data Structures & Algorithms', units: 3, score: 72 },
          { code: 'CSC 206', title: 'Computer Hardware Systems', units: 2, score: 69 },
        ],
      },
    ],
  },
  {
    key: 'student2',
    fullName: 'Zainab Lawal',
    matricNo: 'CSC/26/0002',
    deptCode: 'CSC',
    level: 300,
    admissionSession: '2024/2025',
    entryMode: 'utme',
    advisorKey: 'lecturer',
    semesters: [
      {
        session: '2024/2025',
        semester: 1,
        courses: [
          { code: 'CSC 201', title: 'Computer Programming I', units: 3, score: 63 },
          { code: 'CSC 203', title: 'Discrete Structures', units: 3, score: 56 },
          { code: 'GNS 201', title: 'Nigerian Peoples & Culture', units: 2, score: 60 },
        ],
      },
      {
        session: '2024/2025',
        semester: 2,
        courses: [
          { code: 'CSC 202', title: 'Computer Programming II', units: 3, score: 34 },
          { code: 'CSC 204', title: 'Data Structures & Algorithms', units: 3, score: 42 },
          { code: 'CSC 206', title: 'Computer Hardware Systems', units: 2, score: 44 },
        ],
      },
    ],
  },
  {
    key: 'student3',
    fullName: 'Emeka Nwosu',
    matricNo: 'CSC/26/0003',
    deptCode: 'CSC',
    level: 100,
    admissionSession: '2026/2027',
    entryMode: 'utme',
    advisorKey: 'lecturer2',
    semesters: [
      {
        session: '2026/2027',
        semester: 1,
        courses: [
          { code: 'CSC 101', title: 'Introduction to Computing', units: 3, score: 82 },
          { code: 'MTH 101', title: 'Elementary Mathematics I', units: 3, score: 74 },
          { code: 'PHY 101', title: 'General Physics I', units: 2, score: 71 },
        ],
      },
    ],
  },
  {
    key: 'student4',
    fullName: 'Sadiq Abubakar',
    matricNo: 'CSC/26/0004',
    deptCode: 'CSC',
    level: 200,
    admissionSession: '2025/2026',
    entryMode: 'utme',
    advisorKey: null,
    semesters: [
      {
        session: '2025/2026',
        semester: 1,
        courses: [
          { code: 'CSC 201', title: 'Computer Programming I', units: 3, score: 68 },
          { code: 'CSC 203', title: 'Discrete Structures', units: 3, score: 54 },
        ],
      },
    ],
  },
  {
    key: 'student5',
    fullName: 'Chisom Okafor',
    matricNo: 'CSC/23/0005',
    deptCode: 'CSC',
    level: 400,
    admissionSession: '2023/2024',
    entryMode: 'direct_entry',
    advisorKey: null,
    semesters: [
      {
        session: '2025/2026',
        semester: 1,
        courses: [
          { code: 'CSC 301', title: 'Operating Systems', units: 3, score: 76 },
          { code: 'CSC 305', title: 'Software Engineering', units: 3, score: 69 },
          { code: 'CSC 307', title: 'Database Management Systems', units: 3, score: 74 },
        ],
      },
    ],
  },

  // Software Engineering (SWE)
  {
    key: 'student_swe1',
    fullName: 'Damilare Ogunbiyi',
    matricNo: 'SWE/26/0001',
    deptCode: 'SWE',
    level: 200,
    admissionSession: '2025/2026',
    entryMode: 'utme',
    advisorKey: 'lecturer_swe',
    semesters: [
      {
        session: '2025/2026',
        semester: 1,
        courses: [
          { code: 'SWE 201', title: 'Software Design & Architecture', units: 3, score: 78 },
          { code: 'SWE 203', title: 'Object-Oriented Modelling', units: 3, score: 71 },
          { code: 'CSC 201', title: 'Computer Programming I', units: 3, score: 67 },
        ],
      },
    ],
  },
  {
    key: 'student_swe2',
    fullName: 'Tobi Adeyinka',
    matricNo: 'SWE/26/0002',
    deptCode: 'SWE',
    level: 200,
    admissionSession: '2025/2026',
    entryMode: 'utme',
    advisorKey: 'lecturer_swe',
    semesters: [
      {
        session: '2025/2026',
        semester: 1,
        courses: [
          { code: 'SWE 201', title: 'Software Design & Architecture', units: 3, score: 38 },
          { code: 'SWE 203', title: 'Object-Oriented Modelling', units: 3, score: 45 },
          { code: 'CSC 201', title: 'Computer Programming I', units: 3, score: 47 },
        ],
      },
    ],
  },

  // Cybersecurity (CYB)
  {
    key: 'student_cyb1',
    fullName: 'Favour Chukwu',
    matricNo: 'CYB/26/0001',
    deptCode: 'CYB',
    level: 300,
    admissionSession: '2024/2025',
    entryMode: 'utme',
    advisorKey: 'lecturer_cyb',
    semesters: [
      {
        session: '2025/2026',
        semester: 1,
        courses: [
          { code: 'CYB 301', title: 'Network & Perimeter Security', units: 3, score: 73 },
          { code: 'CYB 303', title: 'Applied Cryptography', units: 3, score: 68 },
        ],
      },
    ],
  },
  {
    key: 'student_cyb2',
    fullName: 'Ibrahim Garba',
    matricNo: 'CYB/26/0002',
    deptCode: 'CYB',
    level: 300,
    admissionSession: '2024/2025',
    entryMode: 'utme',
    advisorKey: 'lecturer_cyb',
    semesters: [
      {
        session: '2025/2026',
        semester: 1,
        courses: [
          { code: 'CYB 301', title: 'Network & Perimeter Security', units: 3, score: 35 },
          { code: 'CYB 303', title: 'Applied Cryptography', units: 3, score: 43 },
        ],
      },
    ],
  },

  // Data Science (DAS)
  {
    key: 'student_das1',
    fullName: 'Grace Oladipo',
    matricNo: 'DAS/26/0001',
    deptCode: 'DAS',
    level: 200,
    admissionSession: '2025/2026',
    entryMode: 'utme',
    advisorKey: 'lecturer_das',
    semesters: [
      {
        session: '2025/2026',
        semester: 1,
        courses: [
          { code: 'DAS 201', title: 'Statistical Computing', units: 3, score: 80 },
          { code: 'DAS 203', title: 'Data Wrangling & Ethics', units: 3, score: 72 },
        ],
      },
    ],
  },
  {
    key: 'student_das2',
    fullName: 'Aisha Mohammed',
    matricNo: 'DAS/26/0002',
    deptCode: 'DAS',
    level: 200,
    admissionSession: '2025/2026',
    entryMode: 'utme',
    advisorKey: 'lecturer_das',
    semesters: [
      {
        session: '2025/2026',
        semester: 1,
        courses: [
          { code: 'DAS 201', title: 'Statistical Computing', units: 3, score: 36 },
          { code: 'DAS 203', title: 'Data Wrangling & Ethics', units: 3, score: 41 },
        ],
      },
    ],
  },

  // Information and Communication Technology (ICT)
  {
    key: 'student_ict1',
    fullName: 'Samuel Adekunle',
    matricNo: 'ICT/26/0001',
    deptCode: 'ICT',
    level: 100,
    admissionSession: '2026/2027',
    entryMode: 'utme',
    advisorKey: 'lecturer_ict',
    semesters: [
      {
        session: '2026/2027',
        semester: 1,
        courses: [
          { code: 'ICT 101', title: 'Information Systems Fundamentals', units: 3, score: 74 },
          { code: 'ICT 103', title: 'Telecommunications Basics', units: 3, score: 65 },
        ],
      },
    ],
  },
  {
    key: 'student_ict2',
    fullName: 'Blessing Okafor',
    matricNo: 'ICT/23/0002',
    deptCode: 'ICT',
    level: 400,
    admissionSession: '2023/2024',
    entryMode: 'direct_entry',
    advisorKey: null,
    semesters: [
      {
        session: '2025/2026',
        semester: 1,
        courses: [
          { code: 'ICT 401', title: 'Enterprise Network Architecture', units: 3, score: 71 },
          { code: 'ICT 403', title: 'IT Governance & Policy', units: 3, score: 66 },
        ],
      },
    ],
  },
];

export const DEMO_COHORT_PLAN: ReadonlyArray<{
  deptCode: DeptCode;
  level: number;
  admissionSession: string;
  lecturerKey: string;
}> = [
  { deptCode: 'CSC', level: 300, admissionSession: '2024/2025', lecturerKey: 'lecturer' },
  { deptCode: 'CSC', level: 100, admissionSession: '2026/2027', lecturerKey: 'lecturer2' },
  { deptCode: 'SWE', level: 200, admissionSession: '2025/2026', lecturerKey: 'lecturer_swe' },
  { deptCode: 'CYB', level: 300, admissionSession: '2024/2025', lecturerKey: 'lecturer_cyb' },
  { deptCode: 'DAS', level: 200, admissionSession: '2025/2026', lecturerKey: 'lecturer_das' },
  { deptCode: 'ICT', level: 100, admissionSession: '2026/2027', lecturerKey: 'lecturer_ict' },
];

export function getDemoAuthCredentials(roleKey: DemoProfileKey): {
  email: string;
  password: string;
} {
  const password = process.env.DEMO_SEED_PASSWORD || 'LasuTest!2026';
  switch (roleKey) {
    case 'student':
      return { email: studentAuthEmail('CSC/26/0001'), password };
    case 'student_at_risk':
      return { email: studentAuthEmail('CSC/26/0002'), password };
    case 'student_unassigned':
      return { email: studentAuthEmail('CSC/26/0004'), password };
    case 'student_400':
      return { email: studentAuthEmail('CSC/23/0005'), password };
    case 'student_swe':
      return { email: studentAuthEmail('SWE/26/0001'), password };
    case 'student_das':
      return { email: studentAuthEmail('DAS/26/0002'), password };
    case 'lecturer':
      return { email: 'lecturer.test@lasuadvisor.test', password };
    case 'lecturer_unassigned':
      return { email: 'lecturer3.test@lasuadvisor.test', password };
    case 'lecturer_swe':
      return { email: 'lecturer.swe@lasuadvisor.test', password };
    case 'hod':
      return { email: 'hod.test@lasuadvisor.test', password };
    case 'hod_swe':
      return { email: 'hod.swe@lasuadvisor.test', password };
    case 'hod_cyb':
      return { email: 'hod.cyb@lasuadvisor.test', password };
    case 'hod_das':
      return { email: 'hod.das@lasuadvisor.test', password };
    case 'hod_ict':
      return { email: 'hod.ict@lasuadvisor.test', password };
    case 'dean':
      return { email: 'dean.test@lasuadvisor.test', password };
    case 'admin':
      return { email: 'admin.test@lasuadvisor.test', password };
  }
}

export const DEMO_SEED_MARKER_ACTION = 'demo_dataset_initialized';
export const DEMO_SEED_MARKER_VERSION = 'v5_five_depts';

export function shouldSeedMissingRecord(existingIds: ReadonlySet<string>, id: string): boolean {
  return !existingIds.has(id);
}

export async function seedDemoDataset(
  service: SupabaseClient<Database>,
  options?: { syncAuthEmail?: string }
) {
  const password = process.env.DEMO_SEED_PASSWORD || 'LasuTest!2026';

  const { data: seedMarker } = await service
    .from('audit_events')
    .select('id')
    .eq('action', DEMO_SEED_MARKER_ACTION)
    .eq('entity_id', DEMO_SEED_MARKER_VERSION)
    .limit(1)
    .maybeSingle();

  const alreadyInitialized = Boolean(seedMarker?.id);

  // 1. Ensure primary faculty and all 5 departments (CSC, SWE, CYB, DAS, ICT) + 100L-400L classes
  let { data: cscDept } = await service
    .from('departments')
    .select('id, faculty_id, name, code')
    .eq('code', 'CSC')
    .maybeSingle();

  let primaryFacultyId = cscDept?.faculty_id ?? null;
  if (!primaryFacultyId) {
    const { data: existingFac } = await service
      .from('faculties')
      .select('id')
      .order('name', { ascending: true })
      .limit(1)
      .maybeSingle();

    if (existingFac?.id) {
      primaryFacultyId = existingFac.id;
    } else {
      const { data: createdFac, error: facErr } = await service
        .from('faculties')
        .insert({ name: 'Faculty of Computing & Information Technology' })
        .select('id')
        .single();
      if (facErr || !createdFac) {
        throw new Error(facErr?.message ?? 'Could not create primary faculty.');
      }
      primaryFacultyId = createdFac.id;
    }
  }

  const deptMap = new Map<DeptCode, { id: string; faculty_id: string; name: string }>();

  for (const spec of FACULTY_DEPARTMENTS) {
    const { data: existingDept } = await service
      .from('departments')
      .select('id, faculty_id, name, code')
      .eq('code', spec.code)
      .maybeSingle();

    if (existingDept) {
      deptMap.set(spec.code, {
        id: existingDept.id,
        faculty_id: existingDept.faculty_id ?? primaryFacultyId,
        name: existingDept.name ?? spec.name,
      });
    } else {
      const { data: insertedDept, error: deptInsErr } = await service
        .from('departments')
        .insert({
          code: spec.code,
          name: spec.name,
          faculty_id: primaryFacultyId,
        })
        .select('id, faculty_id, name')
        .single();
      if (deptInsErr || !insertedDept) {
        throw new Error(deptInsErr?.message ?? `Could not create ${spec.code} department.`);
      }
      deptMap.set(spec.code, insertedDept);
    }
  }

  cscDept = deptMap.get('CSC')
    ? { ...deptMap.get('CSC')!, code: 'CSC' }
    : cscDept;

  // Insert any missing 100L-400L classes without overwriting existing class flags
  for (const dept of deptMap.values()) {
    await service.from('department_classes').upsert(
      COHORT_LEVELS.map((level) => ({
        department_id: dept.id,
        level,
        is_active: true,
      })),
      { onConflict: 'department_id,level', ignoreDuplicates: true }
    );
  }

  // 2. List auth users once for fast non-destructive lookup
  const users = new Map<string, string>();
  let page = 1;
  while (true) {
    const { data, error } = await service.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(error.message);
    for (const user of data.users) {
      if (user.email) users.set(user.email.toLowerCase(), user.id);
    }
    if (data.users.length < 1000) break;
    page += 1;
  }

  const syncEmailTarget = options?.syncAuthEmail?.trim().toLowerCase() || null;

  async function ensureUser(email: string, metadata: Record<string, string>) {
    const key = email.toLowerCase();
    const existing = users.get(key);
    if (existing) {
      // Never mutate existing accounts unless this specific demo account failed sign-in
      if (syncEmailTarget === key) {
        const { error: updateErr } = await service.auth.admin.updateUserById(existing, {
          password,
          email_confirm: true,
        });
        if (updateErr) throw new Error(updateErr.message);
      }
      return existing;
    }

    const { data, error } = await service.auth.admin.createUser({
      email: key,
      password,
      email_confirm: true,
      user_metadata: metadata,
    });
    if (error || !data.user) {
      throw new Error(error?.message ?? `Could not create ${email}`);
    }
    users.set(key, data.user.id);
    return data.user.id;
  }

  // 3. Seed missing staff accounts across all 5 departments + Dean + Admin (never overwrite edits)
  const staffIds: Record<string, string> = {};
  for (const member of DEMO_STAFF) {
    const id = await ensureUser(member.email, { account_type: 'staff' });
    staffIds[member.key] = id;
  }

  const { data: existingStaffProfiles } = await service
    .from('profiles')
    .select('id')
    .in('id', Object.values(staffIds));
  const existingStaffProfileIds = new Set((existingStaffProfiles ?? []).map((p) => p.id));

  for (const member of DEMO_STAFF) {
    const id = staffIds[member.key];
    if (!id || !shouldSeedMissingRecord(existingStaffProfileIds, id)) continue;
    const dept = member.deptCode ? deptMap.get(member.deptCode) ?? null : null;
    const { error } = await service.from('profiles').insert({
      id,
      full_name: member.fullName,
      email: member.email,
      staff_id: member.staffId,
      role: member.role,
      department_id:
        member.role === 'admin' || member.role === 'dean' ? null : dept?.id ?? null,
      faculty_id: member.role === 'admin' ? null : primaryFacultyId,
    });
    if (error) throw new Error(error.message);
  }

  // 4. Seed initial same-department cohort assignments ONLY if no seed marker & no history for that level/lecturer
  if (!alreadyInitialized) {
    for (const cp of DEMO_COHORT_PLAN) {
      const dept = deptMap.get(cp.deptCode);
      const lecturerId = staffIds[cp.lecturerKey];
      if (!dept || !lecturerId) continue;

      const [{ data: anyLevelHistory }, { data: anyLecturerHistory }] = await Promise.all([
        service
          .from('adviser_assignments')
          .select('id')
          .eq('department_id', dept.id)
          .eq('level', cp.level)
          .limit(1)
          .maybeSingle(),
        service
          .from('adviser_assignments')
          .select('id')
          .eq('lecturer_id', lecturerId)
          .limit(1)
          .maybeSingle(),
      ]);

      if (!anyLevelHistory && !anyLecturerHistory) {
        const { error } = await service.from('adviser_assignments').insert({
          lecturer_id: lecturerId,
          department_id: dept.id,
          programme: dept.name,
          admission_session: cp.admissionSession,
          level: cp.level,
        });
        if (error) throw new Error(error.message);
      }
    }
  }

  // 5. Seed missing realistic students across all 5 departments + graded courses (never overwrite existing student profiles!)
  const studentIds: Record<string, string> = {};
  for (const st of DEMO_STUDENTS) {
    const dept = deptMap.get(st.deptCode);
    if (!dept) continue;

    const studentMeta = {
      account_type: 'student',
      full_name: st.fullName,
      matric_no: st.matricNo,
      department: dept.name,
      programme: dept.name,
      level: String(st.level),
      admission_session: st.admissionSession,
      entry_mode: st.entryMode,
    };
    const sid = await ensureUser(studentAuthEmail(st.matricNo), studentMeta);
    studentIds[st.key] = sid;
  }

  const allStudentIds = Object.values(studentIds);
  const [{ data: existingStudentBaseProfiles }, { data: existingStudentAcademic }] =
    allStudentIds.length > 0
      ? await Promise.all([
          service.from('profiles').select('id').in('id', allStudentIds),
          service.from('student_profiles').select('user_id').in('user_id', allStudentIds),
        ])
      : [{ data: [] }, { data: [] }];

  const existingStudentBaseSet = new Set(
    (existingStudentBaseProfiles ?? []).map((p) => p.id)
  );
  const existingStudentAcademicSet = new Set(
    (existingStudentAcademic ?? []).map((p) => p.user_id)
  );

  for (const st of DEMO_STUDENTS) {
    const dept = deptMap.get(st.deptCode);
    const sid = studentIds[st.key];
    if (!dept || !sid) continue;

    if (shouldSeedMissingRecord(existingStudentBaseSet, sid)) {
      const { error: studentProfileErr } = await service.from('profiles').insert({
        id: sid,
        full_name: st.fullName,
        email: null,
        staff_id: null,
        role: 'student',
        department_id: dept.id,
        faculty_id: primaryFacultyId,
      });
      if (studentProfileErr) throw new Error(studentProfileErr.message);
    }

    if (shouldSeedMissingRecord(existingStudentAcademicSet, sid)) {
      const assignedAdvisorId = st.advisorKey ? staffIds[st.advisorKey] ?? null : null;
      await service.from('student_profiles').insert({
        user_id: sid,
        matric_no: st.matricNo,
        programme: dept.name,
        level: st.level,
        admission_session: st.admissionSession,
        entry_mode: st.entryMode,
        assigned_advisor_id: assignedAdvisorId,
      });
    }

    if (!alreadyInitialized || shouldSeedMissingRecord(existingStudentAcademicSet, sid)) {
      for (const sem of st.semesters) {
        let termId: string | null = null;
        const { data: existingTerm } = await service
          .from('academic_terms')
          .select('id')
          .eq('session', sem.session)
          .eq('semester', sem.semester)
          .maybeSingle();
        if (existingTerm?.id) {
          termId = existingTerm.id;
        } else {
          const { data: createdTerm } = await service
            .from('academic_terms')
            .insert({ session: sem.session, semester: sem.semester, is_active: false })
            .select('id')
            .maybeSingle();
          termId = createdTerm?.id ?? null;
        }

        const { data: existingSub } = await service
          .from('result_submissions')
          .select('id')
          .eq('student_id', sid)
          .eq('session', sem.session)
          .eq('semester', sem.semester)
          .maybeSingle();

        if (!existingSub) {
          const { data: insertedSub } = await service
            .from('result_submissions')
            .insert({
              student_id: sid,
              term_id: termId,
              document_name: `${st.matricNo.replace(/\//g, '-')}-${sem.session.replace('/', '-')}-S${sem.semester}.pdf`,
              ocr_matric_no: st.matricNo,
              ocr_text: `LAGOS STATE UNIVERSITY\nMATRICULATION NUMBER: ${st.matricNo}\n${sem.session} - ${sem.semester === 1 ? 'FIRST' : 'SECOND'} SEMESTER`,
              status: 'verified',
              session: sem.session,
              semester: sem.semester,
              level: st.level,
            })
            .select('id')
            .single();

          if (insertedSub?.id) {
            await service.from('result_courses').insert(
              sem.courses.map((c) => {
                const graded = calculateGradeFromScore(c.score);
                return {
                  submission_id: insertedSub.id,
                  course_code: c.code,
                  course_title: c.title,
                  units: c.units,
                  score: c.score,
                  grade: graded.grade,
                  grade_point: graded.gradePoint,
                };
              })
            );
          }
        }
      }
    }
  }

  // 6. Seed starter active chat messages & meeting ONLY on first initialization
  if (!alreadyInitialized) {
    const starterPairs = [
      {
        a: staffIds.dean,
        b: staffIds.hod,
        kind: 'staff' as const,
        sender: staffIds.dean,
        recipient: staffIds.hod,
        body: 'Please verify 200L and 400L advisor allocations in Computer Science before Friday.',
      },
      {
        a: staffIds.dean,
        b: staffIds.hod_swe,
        kind: 'staff' as const,
        sender: staffIds.dean,
        recipient: staffIds.hod_swe,
        body: 'Share Software Engineering 200L at-risk advising outcomes ahead of the faculty review.',
      },
      {
        a: staffIds.hod,
        b: staffIds.lecturer,
        kind: 'staff' as const,
        sender: staffIds.hod,
        recipient: staffIds.lecturer,
        body: 'Please prioritize advising follow-ups for 300L CSC students showing a GPA drop this term.',
      },
      {
        a: staffIds.hod,
        b: staffIds.lecturer3,
        kind: 'staff' as const,
        sender: staffIds.hod,
        recipient: staffIds.lecturer3,
        body: 'You are available for upcoming 200L or 400L cohort coverage review in Computer Science.',
      },
      {
        a: studentIds.student,
        b: staffIds.lecturer,
        kind: 'student_advisor' as const,
        sender: staffIds.lecturer,
        recipient: studentIds.student,
        body: 'Good improvement in 2024/2025 Second Semester. Keep up your course registration pace.',
      },
      {
        a: studentIds.student2,
        b: staffIds.lecturer,
        kind: 'student_advisor' as const,
        sender: staffIds.lecturer,
        recipient: studentIds.student2,
        body: 'Let us review your CSC 202 carryover retake plan before registration closes.',
      },
      {
        a: studentIds.student_swe1,
        b: staffIds.lecturer_swe,
        kind: 'student_advisor' as const,
        sender: staffIds.lecturer_swe,
        recipient: studentIds.student_swe1,
        body: 'Welcome to 200L Software Engineering advising. Reach out here whenever you need course guidance.',
      },
      {
        a: studentIds.student_das2,
        b: staffIds.lecturer_das,
        kind: 'student_advisor' as const,
        sender: staffIds.lecturer_das,
        recipient: studentIds.student_das2,
        body: 'Let us schedule a 200L Data Science advising check-in for DAS 201 recovery.',
      },
    ];

    for (const pair of starterPairs) {
      if (!pair.a || !pair.b) continue;
      try {
        const { data: existingChat, error: chatCheckErr } = await service
          .from('chats')
          .select('id')
          .or(
            `and(student_id.eq.${pair.a},advisor_id.eq.${pair.b}),and(student_id.eq.${pair.b},advisor_id.eq.${pair.a})`
          )
          .eq('status', 'active')
          .maybeSingle();

        if (chatCheckErr) {
          // If chats table is missing from schema cache, store starter messages directly on messages
          const { count } = await service
            .from('messages')
            .select('id', { count: 'exact', head: true })
            .or(
              `and(sender_id.eq.${pair.sender},recipient_id.eq.${pair.recipient}),and(sender_id.eq.${pair.recipient},recipient_id.eq.${pair.sender})`
            );
          if ((count ?? 0) === 0) {
            await service.from('messages').insert({
              sender_id: pair.sender,
              recipient_id: pair.recipient,
              body: pair.body,
            });
          }
          continue;
        }

        let chatId = existingChat?.id;
        if (!chatId) {
          const { data: createdChat } = await service
            .from('chats')
            .insert({
              student_id: pair.a,
              advisor_id: pair.b,
              chat_kind: pair.kind,
              status: 'active',
            })
            .select('id')
            .maybeSingle();
          chatId = createdChat?.id;
        }

        if (chatId) {
          const { count } = await service
            .from('messages')
            .select('id', { count: 'exact', head: true })
            .eq('chat_id', chatId);
          if ((count ?? 0) === 0) {
            await service.from('messages').insert({
              chat_id: chatId,
              sender_id: pair.sender,
              recipient_id: pair.recipient,
              body: pair.body,
            });
          }
        }
      } catch {
        // Non-fatal during initial seed
      }
    }

    if (studentIds.student2 && staffIds.lecturer) {
      const { count: meetingCount } = await service
        .from('advising_meetings')
        .select('id', { count: 'exact', head: true })
        .eq('student_id', studentIds.student2);
      if ((meetingCount ?? 0) === 0) {
        const tomorrow = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString();
        await service.from('advising_meetings').insert({
          student_id: studentIds.student2,
          advisor_id: staffIds.lecturer,
          requested_by: staffIds.lecturer,
          title: 'Academic Recovery & Carryover Review',
          agenda: 'Review CSC 202 carryover retake strategy and semester GPA recovery plan.',
          meeting_mode: 'in_person',
          location_or_link: 'CSC Advising Office · Room 104',
          scheduled_for: tomorrow,
          duration_minutes: 30,
          status: 'confirmed',
        });
      }
    }

    await service.from('audit_events').insert({
      action: DEMO_SEED_MARKER_ACTION,
      entity_type: 'system',
      entity_id: DEMO_SEED_MARKER_VERSION,
      metadata: {
        departments: FACULTY_DEPARTMENTS.map((d) => d.code),
        initialized_at: new Date().toISOString(),
      },
    });
  }

  return {
    studentIds,
    staffIds,
    credentials: {
      student: { identifier: 'CSC/26/0001' },
      atRiskStudent: { identifier: 'CSC/26/0002' },
      unassignedStudent: { identifier: 'CSC/26/0004' },
      graduatingStudent: { identifier: 'CSC/23/0005' },
      lecturer: { email: DEMO_STAFF[0].email },
      hod: { email: 'hod.test@lasuadvisor.test' },
      dean: { email: 'dean.test@lasuadvisor.test' },
      admin: { email: 'admin.test@lasuadvisor.test' },
    },
  };
}
