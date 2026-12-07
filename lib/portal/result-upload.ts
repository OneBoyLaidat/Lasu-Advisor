import { NextResponse } from 'next/server';
import {
  calculateGradeFromScore,
  evaluateResultScanAnomalies,
  getCurrentAcademicSession,
  type ParsedOcrCourse,
} from '@/lib/academic';
import { normalizeMatric } from '@/lib/identity';
import {
  type AuthenticatedPortalContext,
  getResultsPageData,
  getStudentResultScans,
  resolveAdvisorIdForStudent,
} from '@/lib/portal/server';

export type IncomingCourse = {
  course_code: string;
  course_title?: string;
  units: number;
  score: number;
};

export type ResultUploadBody = {
  ocrText?: string;
  documentName?: string;
  session?: string;
  semester?: number;
  courses?: IncomingCourse[];
};

async function resolveRelevantLecturerId(
  ctx: AuthenticatedPortalContext
): Promise<string | null> {
  const advisorId = await resolveAdvisorIdForStudent(ctx, ctx.userId);
  if (advisorId) return advisorId;

  if (ctx.departmentId) {
    const { data: hod } = await ctx.reader
      .from('profiles')
      .select('id')
      .eq('department_id', ctx.departmentId)
      .eq('role', 'hod')
      .limit(1)
      .maybeSingle();
    if (hod?.id) return hod.id;
  }

  return null;
}

export async function handleStudentResultUpload(
  ctx: AuthenticatedPortalContext,
  body: ResultUploadBody
) {
  if (ctx.profile.role !== 'student') {
    return NextResponse.json(
      { error: 'Only students may submit OCR result slips.' },
      { status: 403 }
    );
  }

  const ocrText = (body.ocrText || '').trim();
  const documentName = (body.documentName || 'result-slip.pdf').trim().slice(0, 255);
  const session =
    body.session && /^\d{4}\/\d{4}$/.test(body.session)
      ? body.session
      : getCurrentAcademicSession();
  const semester: 1 | 2 = body.semester === 2 ? 2 : 1;

  const expectedMatric = normalizeMatric(ctx.profile.matric_no || '');
  if (!expectedMatric) {
    return NextResponse.json(
      { error: 'Your student matriculation number is missing from your profile.' },
      { status: 400 }
    );
  }

  const rawCourses = Array.isArray(body.courses) ? body.courses : [];
  const validCourses: ParsedOcrCourse[] = [];
  let hasInvalidUnits = false;

  for (const c of rawCourses) {
    const code = String(c.course_code || '')
      .trim()
      .toUpperCase()
      .replace(/\s+/g, ' ');
    const title = String(c.course_title || '').trim() || `${code} Course`;
    const units = Number.parseInt(String(c.units ?? ''), 10);
    const score = Number.parseFloat(String(c.score ?? ''));
    if (!code) continue;
    if (!Number.isFinite(units) || units < 1 || units > 12) {
      hasInvalidUnits = true;
      continue;
    }
    if (!Number.isFinite(score) || score < 0 || score > 100) continue;
    const graded = calculateGradeFromScore(score);
    validCourses.push({
      course_code: code,
      course_title: title,
      units,
      score: Number(score.toFixed(2)),
      grade: graded.grade,
      grade_point: graded.gradePoint,
      passed: graded.passed,
    });
  }

  const uniqueCourses = Array.from(
    new Map(validCourses.map((c) => [c.course_code, c])).values()
  );

  const initialEval = evaluateResultScanAnomalies({
    ocrText,
    expectedMatric,
    courses: uniqueCourses,
  });

  if (hasInvalidUnits && !initialEval.faults.some((f) => f.code === 'INVALID_UNITS')) {
    initialEval.faults.push({
      code: 'INVALID_UNITS',
      severity: 'warning',
      message: 'One or more uploaded course rows contained missing or invalid credit units.',
    });
    initialEval.anomalies = initialEval.faults.map((f) => f.message);
  }

  const writer = ctx.service ?? ctx.supabase;
  const relevantAdvisorId = await resolveRelevantLecturerId(ctx);

  // If matriculation number mismatches, log scan, notify student + advisor, and block transcript persistence
  if (!initialEval.matricMatched) {
    let scanId: string | null = null;
    const { data: scanInsert } = await writer
      .from('result_scans')
      .insert({
        student_id: ctx.userId,
        submission_id: null,
        document_name: documentName,
        extracted_matric_no: initialEval.extractedMatric,
        matric_matched: false,
        validation_status: 'matric_mismatch',
        computed_gpa: initialEval.computedGpa,
        fault_flags: initialEval.faults as never,
        anomalies: initialEval.anomalies,
        notifications_dispatched: true,
      })
      .select('id')
      .maybeSingle();
    scanId = scanInsert?.id ?? null;

    const mismatchMessage =
      initialEval.anomalies[0] ||
      `Uploaded PDF (${documentName}) does not match matriculation number ${expectedMatric}.`;

    const notifs = [
      {
        user_id: ctx.userId,
        kind: 'result' as const,
        title: 'Result PDF matriculation mismatch',
        body: mismatchMessage,
        href: '/dashboard/results',
        metadata: {
          scan_id: scanId,
          document_name: documentName,
          extracted_matric: initialEval.extractedMatric,
          expected_matric: expectedMatric,
        },
      },
    ];
    if (relevantAdvisorId) {
      notifs.push({
        user_id: relevantAdvisorId,
        kind: 'result' as const,
        title: `Result upload flag: ${ctx.profile.full_name}`,
        body: `${ctx.profile.full_name} (${expectedMatric}) uploaded a result PDF (${documentName}) with a matriculation mismatch (${
          initialEval.extractedMatric || 'none detected'
        }).`,
        href: '/dashboard',
        metadata: {
          scan_id: scanId,
          document_name: documentName,
          extracted_matric: initialEval.extractedMatric,
          expected_matric: expectedMatric,
        },
      });
    }
    await writer.from('notifications').insert(notifs);

    const recentScans = await getStudentResultScans(ctx, ctx.userId);
    return NextResponse.json(
      {
        error: mismatchMessage,
        matricMatched: false,
        validationStatus: 'matric_mismatch',
        faults: initialEval.faults,
        anomalies: initialEval.anomalies,
        recentScans,
      },
      { status: 400 }
    );
  }

  // Ensure or locate academic term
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

  const rawLevelNum =
    Number.parseInt(String(ctx.profile.level || '100').replace(/\D+/g, ''), 10) ||
    100;
  const levelNum = Math.min(400, Math.max(100, rawLevelNum));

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
        {
          error: `Submission saved, but courses could not be stored: ${coursesErr.message}`,
        },
        { status: 500 }
      );
    }
  }

  const updated = await getResultsPageData(ctx);
  const finalEval = evaluateResultScanAnomalies({
    ocrText,
    expectedMatric,
    courses: uniqueCourses,
    overallCgpa: updated.studentOverview?.cgpa ?? null,
  });

  if (hasInvalidUnits && !finalEval.faults.some((f) => f.code === 'INVALID_UNITS')) {
    finalEval.faults.push({
      code: 'INVALID_UNITS',
      severity: 'warning',
      message: 'One or more uploaded course rows contained missing or invalid credit units.',
    });
    finalEval.anomalies = finalEval.faults.map((f) => f.message);
  }

  const shouldNotify = finalEval.faults.length > 0;
  const recentCutoff = new Date(Date.now() - 60 * 1000).toISOString();
  const { data: recentDupScan } = await writer
    .from('result_scans')
    .select('id, notifications_dispatched')
    .eq('student_id', ctx.userId)
    .eq('document_name', documentName)
    .eq('validation_status', finalEval.validationStatus)
    .gte('created_at', recentCutoff)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (recentDupScan?.id) {
    const recentScans = await getStudentResultScans(ctx, ctx.userId);
    return NextResponse.json(
      {
        ok: true,
        idempotent: true,
        submissionId,
        scanId: recentDupScan.id,
        matricMatched: true,
        validationStatus: finalEval.validationStatus,
        computedGpa: finalEval.computedGpa,
        faults: finalEval.faults,
        anomalies: finalEval.anomalies,
        notificationsDispatched: false,
        recentScans,
        ...updated,
      },
      { status: 200 }
    );
  }

  let scanId: string | null = null;
  const { data: scanRow } = await writer
    .from('result_scans')
    .insert({
      student_id: ctx.userId,
      submission_id: submissionId,
      document_name: documentName,
      extracted_matric_no: finalEval.extractedMatric || expectedMatric,
      matric_matched: true,
      validation_status: finalEval.validationStatus,
      computed_gpa: finalEval.computedGpa,
      fault_flags: finalEval.faults as never,
      anomalies: finalEval.anomalies,
      notifications_dispatched: shouldNotify,
    })
    .select('id')
    .maybeSingle();
  scanId = scanRow?.id ?? null;

  if (shouldNotify) {
    const summaryText = finalEval.anomalies.join(' ');
    const alertNotifs: Array<{
      user_id: string;
      kind: 'result';
      title: string;
      body: string;
      href: string;
      metadata: Record<string, unknown>;
    }> = [
      {
        user_id: ctx.userId,
        kind: 'result',
        title: `Academic result alert (${session} · S${semester})`,
        body: summaryText,
        href: '/dashboard/results',
        metadata: {
          scan_id: scanId,
          submission_id: submissionId,
          faults: finalEval.faults,
          computed_gpa: finalEval.computedGpa,
          cgpa: updated.studentOverview?.cgpa ?? null,
        },
      },
    ];

    if (relevantAdvisorId) {
      alertNotifs.push({
        user_id: relevantAdvisorId,
        kind: 'result',
        title: `Student academic alert: ${ctx.profile.full_name}`,
        body: `${ctx.profile.full_name} (${expectedMatric}) uploaded ${session} Semester ${semester} results with faults: ${summaryText}`,
        href: `/dashboard?scheduleWith=${encodeURIComponent(ctx.userId)}#meetings`,
        metadata: {
          scan_id: scanId,
          submission_id: submissionId,
          student_id: ctx.userId,
          matric_no: expectedMatric,
          faults: finalEval.faults,
          computed_gpa: finalEval.computedGpa,
          cgpa: updated.studentOverview?.cgpa ?? null,
        },
      });
    }

    await writer.from('notifications').insert(alertNotifs as never);
  }

  await writer.from('audit_events').insert({
    actor_id: ctx.userId,
    action: shouldNotify ? 'result_scan_fault_detected' : 'ocr_verified',
    entity_type: 'result_submission',
    entity_id: submissionId,
    metadata: {
      session,
      semester,
      courses_count: uniqueCourses.length,
      validation_status: finalEval.validationStatus,
      fault_count: finalEval.faults.length,
    },
  });

  const recentScans = await getStudentResultScans(ctx, ctx.userId);
  return NextResponse.json(
    {
      ok: true,
      submissionId,
      scanId,
      matricMatched: true,
      validationStatus: finalEval.validationStatus,
      computedGpa: finalEval.computedGpa,
      faults: finalEval.faults,
      anomalies: finalEval.anomalies,
      notificationsDispatched: shouldNotify,
      recentScans,
      ...updated,
    },
    { status: 201 }
  );
}
