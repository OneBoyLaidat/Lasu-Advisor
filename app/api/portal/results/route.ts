import { NextResponse } from 'next/server';
import {
  calculateGradeFromScore,
  getCurrentAcademicSession,
} from '@/lib/academic';
import { normalizeMatric } from '@/lib/identity';
import {
  getAuthenticatedPortalContext,
  getResultsPageData,
} from '@/lib/portal/server';

export const dynamic = 'force-dynamic';

type IncomingCourse = {
  course_code: string;
  course_title?: string;
  units: number;
  score: number;
};

export async function GET() {
  const ctx = await getAuthenticatedPortalContext();
  if (!ctx.authenticated) {
    return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 });
  }
  if (ctx.incomplete) {
    return NextResponse.json({ error: 'Profile incomplete' }, { status: 409 });
  }
  if (ctx.profile.role === 'admin') {
    return NextResponse.json(
      { error: 'Administrators do not have access to student academic results.' },
      { status: 403 }
    );
  }

  const data = await getResultsPageData(ctx);
  return NextResponse.json(data);
}

export async function POST(request: Request) {
  const ctx = await getAuthenticatedPortalContext();
  if (!ctx.authenticated) {
    return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 });
  }
  if (ctx.incomplete) {
    return NextResponse.json({ error: 'Profile incomplete' }, { status: 409 });
  }
  if (ctx.profile.role !== 'student') {
    return NextResponse.json(
      { error: 'Only students may submit OCR result slips.' },
      { status: 403 }
    );
  }

  let body: {
    ocrText?: string;
    documentName?: string;
    session?: string;
    semester?: number;
    courses?: IncomingCourse[];
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const ocrText = (body.ocrText || '').trim();
  const documentName = (body.documentName || 'result-slip').trim().slice(0, 255);
  const session =
    body.session && /^\d{4}\/\d{4}$/.test(body.session)
      ? body.session
      : getCurrentAcademicSession();
  const semester = body.semester === 2 ? 2 : 1;

  const expectedMatric = normalizeMatric(ctx.profile.matric_no || '');
  if (!expectedMatric) {
    return NextResponse.json(
      { error: 'Your student matriculation number is missing from your profile.' },
      { status: 400 }
    );
  }

  if (!normalizeMatric(ocrText).includes(expectedMatric)) {
    return NextResponse.json(
      {
        error:
          'The OCR text does not contain your matriculation number and cannot be submitted.',
      },
      { status: 400 }
    );
  }

  const rawCourses = Array.isArray(body.courses) ? body.courses : [];
  const validCourses = rawCourses
    .map((c) => {
      const code = String(c.course_code || '')
        .trim()
        .toUpperCase()
        .replace(/\s+/g, ' ');
      const title = String(c.course_title || '').trim() || `${code} Course`;
      const units = Number.parseInt(String(c.units ?? ''), 10);
      const score = Number.parseFloat(String(c.score ?? ''));
      if (!code || !Number.isFinite(units) || units < 1 || units > 12) return null;
      if (!Number.isFinite(score) || score < 0 || score > 100) return null;
      const graded = calculateGradeFromScore(score);
      return {
        course_code: code,
        course_title: title,
        units,
        score: Number(score.toFixed(2)),
        grade: graded.grade,
        grade_point: graded.gradePoint,
      };
    })
    .filter((c): c is NonNullable<typeof c> => c !== null);

  // Deduplicate by course code within the submission
  const uniqueCourses = Array.from(
    new Map(validCourses.map((c) => [c.course_code, c])).values()
  );

  const writer = ctx.service ?? ctx.supabase;

  // Ensure or locate academic term if available
  let termId: string | null = null;
  const { data: existingTerm } = await writer
    .from('academic_terms')
    .select('id')
    .eq('session', session)
    .eq('semester', semester)
    .maybeSingle();

  if (existingTerm?.id) {
    termId = existingTerm.id;
  } else if (ctx.service) {
    const { data: createdTerm } = await ctx.service
      .from('academic_terms')
      .insert({ session, semester, is_active: false })
      .select('id')
      .maybeSingle();
    termId = createdTerm?.id ?? null;
  }

  const levelNum = Number.parseInt(
    String(ctx.profile.level || '100').replace(/\D+/g, ''),
    10
  ) || 100;

  let submissionId: string | null = null;

  if (termId) {
    const { data: existingSub } = await writer
      .from('result_submissions')
      .select('id')
      .eq('student_id', ctx.userId)
      .eq('term_id', termId)
      .maybeSingle();

    if (existingSub?.id) {
      submissionId = existingSub.id;
      await writer
        .from('result_submissions')
        .update({
          document_name: documentName,
          ocr_matric_no: expectedMatric,
          ocr_text: ocrText,
          session,
          semester,
          level: levelNum,
          status: 'verified',
          submitted_at: new Date().toISOString(),
        })
        .eq('id', submissionId);
    }
  }

  if (!submissionId) {
    const payload = {
      student_id: ctx.userId,
      term_id: termId,
      document_name: documentName,
      ocr_matric_no: expectedMatric,
      ocr_text: ocrText,
      session,
      semester,
      level: levelNum,
      status: 'verified' as const,
    };

    const { data: inserted, error: subErr } = await writer
      .from('result_submissions')
      .insert(payload)
      .select('id')
      .single();

    if (subErr && /session|semester|level/i.test(subErr.message)) {
      // Fallback if migration 202612050001 has not been applied yet
      const { data: fallbackSub, error: fbErr } = await writer
        .from('result_submissions')
        .insert({
          student_id: ctx.userId,
          term_id: termId,
          document_name: documentName,
          ocr_matric_no: expectedMatric,
          ocr_text: ocrText,
          status: 'verified',
        })
        .select('id')
        .single();

      if (fbErr || !fallbackSub) {
        return NextResponse.json(
          { error: fbErr?.message || 'Unable to save result submission.' },
          { status: 500 }
        );
      }
      submissionId = fallbackSub.id;
    } else if (subErr || !inserted) {
      return NextResponse.json(
        { error: subErr?.message || 'Unable to save result submission.' },
        { status: 500 }
      );
    } else {
      submissionId = inserted.id;
    }
  }

  if (submissionId && uniqueCourses.length > 0) {
    await writer.from('result_courses').delete().eq('submission_id', submissionId);
    const { error: coursesErr } = await writer.from('result_courses').insert(
      uniqueCourses.map((c) => ({
        submission_id: submissionId as string,
        course_code: c.course_code,
        course_title: c.course_title,
        units: c.units,
        score: c.score,
        grade: c.grade,
        grade_point: c.grade_point,
      }))
    );

    if (coursesErr) {
      return NextResponse.json(
        { error: `Submission saved, but courses could not be stored: ${coursesErr.message}` },
        { status: 500 }
      );
    }
  }

  await writer.from('audit_events').insert({
    actor_id: ctx.userId,
    action: 'ocr_verified',
    entity_type: 'result_submission',
    entity_id: submissionId,
    metadata: { session, semester, courses_count: uniqueCourses.length },
  });

  const updated = await getResultsPageData(ctx);
  return NextResponse.json({ ok: true, submissionId, ...updated }, { status: 201 });
}
