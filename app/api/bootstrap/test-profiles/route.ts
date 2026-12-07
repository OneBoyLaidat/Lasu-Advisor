import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { calculateGradeFromScore } from '@/lib/academic';
import { studentAuthEmail } from '@/lib/identity';

export const dynamic = 'force-dynamic';

const PASSWORD = 'LasuTest!2026';

const STAFF = [
  {
    key: 'lecturer',
    fullName: 'Dr. Amina Bello',
    email: 'lecturer.test@lasuadvisor.test',
    staffId: 'TEST/LECT/001',
    role: 'lecturer',
  },
  {
    key: 'lecturer2',
    fullName: 'Dr. Ibrahim Musa',
    email: 'lecturer2.test@lasuadvisor.test',
    staffId: 'TEST/LECT/002',
    role: 'lecturer',
  },
  {
    key: 'lecturer3',
    fullName: 'Mrs. Folake Ogunleye',
    email: 'lecturer3.test@lasuadvisor.test',
    staffId: 'TEST/LECT/003',
    role: 'lecturer',
  },
  {
    key: 'lecturer4',
    fullName: 'Mr. Kehinde Balogun',
    email: 'lecturer4.test@lasuadvisor.test',
    staffId: 'TEST/LECT/004',
    role: 'lecturer',
  },
  {
    key: 'hod',
    fullName: 'Dr. Chinedu Okafor',
    email: 'hod.test@lasuadvisor.test',
    staffId: 'TEST/HOD/001',
    role: 'hod',
  },
  {
    key: 'dean',
    fullName: 'Prof. Ifeoma Adeyemi',
    email: 'dean.test@lasuadvisor.test',
    staffId: 'TEST/DEAN/001',
    role: 'dean',
  },
  {
    key: 'admin',
    fullName: 'LASU Test Administrator',
    email: 'admin.test@lasuadvisor.test',
    staffId: 'TEST/ADMIN/001',
    role: 'admin',
  },
] as const;

const TEST_STUDENTS = [
  {
    key: 'student',
    fullName: 'Tunde Adewale',
    matricNo: 'CSC/26/0001',
    level: 300,
    admissionSession: '2024/2025',
    entryMode: 'utme' as const,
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
    level: 300,
    admissionSession: '2024/2025',
    entryMode: 'utme' as const,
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
    level: 100,
    admissionSession: '2026/2027',
    entryMode: 'utme' as const,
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
    level: 200,
    admissionSession: '2025/2026',
    entryMode: 'utme' as const,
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
] as const;

export async function POST(request: Request) {
  const expected = process.env.TEST_PROFILE_SEED_SECRET;
  if (!expected) {
    return NextResponse.json(
      { error: 'Test profile bootstrap is disabled. Set TEST_PROFILE_SEED_SECRET first.' },
      { status: 503 }
    );
  }
  if (request.headers.get('x-test-profile-secret') !== expected) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    return NextResponse.json(
      { error: 'NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.' },
      { status: 503 }
    );
  }

  const service = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: department, error: departmentError } = await service
    .from('departments')
    .select('id,faculty_id,name')
    .eq('code', 'CSC')
    .single();
  if (departmentError || !department) {
    return NextResponse.json(
      { error: 'Computer Science department is missing. Apply the Supabase migrations first.' },
      { status: 409 }
    );
  }

  const users = new Map<string, string>();
  let page = 1;
  while (true) {
    const { data, error } = await service.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    for (const user of data.users) {
      if (user.email) users.set(user.email.toLowerCase(), user.id);
    }
    if (data.users.length < 1000) break;
    page += 1;
  }

  async function ensureUser(email: string, metadata: Record<string, string>) {
    const key = email.toLowerCase();
    const existing = users.get(key);
    if (existing) {
      const { error: updateErr } = await service.auth.admin.updateUserById(existing, {
        password: PASSWORD,
        email_confirm: true,
        user_metadata: metadata,
      });
      if (updateErr) throw new Error(updateErr.message);
      return existing;
    }

    const { data, error } = await service.auth.admin.createUser({
      email: key,
      password: PASSWORD,
      email_confirm: true,
      user_metadata: metadata,
    });
    if (error || !data.user) throw new Error(error?.message ?? `Could not create ${email}`);
    users.set(key, data.user.id);
    return data.user.id;
  }

  try {
    // 1. Seed staff (2 assigned lecturers, 2 unassigned lecturers, HOD, Dean, Admin)
    const staffIds: Record<string, string> = {};
    for (const member of STAFF) {
      const id = await ensureUser(member.email, { account_type: 'staff' });
      staffIds[member.key] = id;
      const { error } = await service.from('profiles').upsert(
        {
          id,
          full_name: member.fullName,
          email: member.email,
          staff_id: member.staffId,
          role: member.role,
          department_id: member.role === 'admin' || member.role === 'dean' ? null : department.id,
          faculty_id: member.role === 'admin' ? null : department.faculty_id,
        },
        { onConflict: 'id' }
      );
      if (error) throw new Error(error.message);
    }

    // 2. Seed cohort assignments: 300L -> lecturer, 100L -> lecturer2; leave 200L/400L/500L unassigned
    const cohortPlan = [
      { level: 300, admissionSession: '2024/2025', lecturerId: staffIds.lecturer },
      { level: 100, admissionSession: '2026/2027', lecturerId: staffIds.lecturer2 },
    ];
    for (const cp of cohortPlan) {
      const { data: existingAssign } = await service
        .from('adviser_assignments')
        .select('id')
        .eq('department_id', department.id)
        .eq('level', cp.level)
        .is('ends_at', null)
        .maybeSingle();
      if (!existingAssign) {
        const { error } = await service.from('adviser_assignments').insert({
          lecturer_id: cp.lecturerId,
          department_id: department.id,
          programme: department.name,
          admission_session: cp.admissionSession,
          level: cp.level,
        });
        if (error) throw new Error(error.message);
      }
    }

    // 3. Seed realistic students + academic terms + graded courses
    const studentIds: Record<string, string> = {};
    for (const st of TEST_STUDENTS) {
      const studentMeta = {
        account_type: 'student',
        full_name: st.fullName,
        matric_no: st.matricNo,
        department: department.name,
        programme: department.name,
        level: String(st.level),
        admission_session: st.admissionSession,
        entry_mode: st.entryMode,
      };
      const sid = await ensureUser(studentAuthEmail(st.matricNo), studentMeta);
      studentIds[st.key] = sid;

      const { error: studentProfileErr } = await service.from('profiles').upsert(
        {
          id: sid,
          full_name: st.fullName,
          email: null,
          staff_id: null,
          role: 'student',
          department_id: department.id,
          faculty_id: department.faculty_id,
        },
        { onConflict: 'id' }
      );
      if (studentProfileErr) throw new Error(studentProfileErr.message);

      const assignedAdvisorId =
        st.level === 300
          ? staffIds.lecturer
          : st.level === 100
            ? staffIds.lecturer2
            : null;

      await service.from('student_profiles').upsert(
        {
          user_id: sid,
          matric_no: st.matricNo,
          programme: department.name,
          level: st.level,
          admission_session: st.admissionSession,
          entry_mode: st.entryMode,
          assigned_advisor_id: assignedAdvisorId,
        },
        { onConflict: 'user_id' }
      );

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

    // 4. Seed starter active chat messages for HOD, lecturers, and students
    const starterPairs = [
      {
        a: staffIds.hod,
        b: staffIds.lecturer,
        kind: 'staff' as const,
        sender: staffIds.hod,
        recipient: staffIds.lecturer,
        body: 'Please prioritize advising follow-ups for 300L students showing a GPA drop this term.',
      },
      {
        a: staffIds.hod,
        b: staffIds.lecturer3,
        kind: 'staff' as const,
        sender: staffIds.hod,
        recipient: staffIds.lecturer3,
        body: 'You are scheduled for upcoming cohort coverage review in Computer Science.',
      },
      {
        a: studentIds.student,
        b: staffIds.lecturer,
        kind: 'student_advisor' as const,
        sender: staffIds.lecturer,
        recipient: studentIds.student,
        body: 'Good improvement in 2024/2025 Second Semester. Keep up your course registration pace.',
      },
    ];

    for (const pair of starterPairs) {
      const { data: existingChat } = await service
        .from('chats')
        .select('id')
        .or(
          `and(student_id.eq.${pair.a},advisor_id.eq.${pair.b}),and(student_id.eq.${pair.b},advisor_id.eq.${pair.a})`
        )
        .eq('status', 'active')
        .maybeSingle();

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
    }

    // 5. Seed starter advising meeting, complaint ticket & adviser remark if empty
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

    const { count: complaintCount } = await service
      .from('student_complaints')
      .select('id', { count: 'exact', head: true })
      .eq('student_id', studentIds.student2);
    if ((complaintCount ?? 0) === 0) {
      await service.from('student_complaints').insert({
        student_id: studentIds.student2,
        department_id: department.id,
        advisor_id: staffIds.lecturer,
        category: 'academic_grading',
        subject: 'CSC 202 practical CA score verification',
        description:
          'Requesting re-verification of my laboratory CA score before registering CSC 202 carryover.',
        semester_label: '2024/2025 · Second Semester',
        course_code: 'CSC 202',
        status: 'in_review',
      });
    }

    const { count: remarkCount } = await service
      .from('adviser_remarks')
      .select('id', { count: 'exact', head: true })
      .eq('student_id', studentIds.student2);
    if ((remarkCount ?? 0) === 0) {
      await service.from('adviser_remarks').insert({
        student_id: studentIds.student2,
        author_id: staffIds.lecturer,
        intervention_type: 'carryover_retake',
        remark:
          'Prioritize CSC 202 carryover registration next semester and reduce elective unit load to restore CGPA above 2.40.',
        session: '2024/2025',
        semester: 2,
      });
    }

    return NextResponse.json({
      created: true,
      credentials: {
        student: { identifier: 'CSC/26/0001', password: PASSWORD },
        atRiskStudent: { identifier: 'CSC/26/0002', password: PASSWORD },
        lecturer: { email: STAFF[0].email, password: PASSWORD },
        hod: { email: STAFF[4].email, password: PASSWORD },
        dean: { email: STAFF[5].email, password: PASSWORD },
        admin: { email: STAFF[6].email, password: PASSWORD },
      },
      ids: { ...studentIds, ...staffIds },
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Bootstrap failed' },
      { status: 500 }
    );
  }
}
