import type {
  AcademicTrendLabel,
  AcademicTrendSeverity,
  DegreeClassification,
  ResultCourseRow,
  ResultScanFault,
  SemesterBreakdown,
  StudentAcademicOverview,
  TrendDirection,
} from './types';
import { normalizeMatric } from './identity';

export type EntryMode = 'utme' | 'direct_entry';

export const LASU_DEPARTMENTS = [
  'Computer Science',
  'Software Engineering',
  'Cybersecurity',
  'Data Science',
  'Information and Communication Technology',
] as const;

export const SECURITY_QUESTIONS = [
  'What is the name of the secondary school you attended?',
  'What city or town were you born in?',
  "What is your mother's maiden name?",
  'What was the name of your childhood best friend?',
  'What was the first LASU course code you registered?',
] as const;

export type GradeLetter = 'A' | 'B' | 'C' | 'D' | 'E' | 'F';

export const COHORT_LEVELS = [100, 200, 300, 400] as const;
export type CohortLevel = (typeof COHORT_LEVELS)[number];

export const AT_RISK_CGPA_CUTOFF = 2.4;

/**
 * Nigerian university 5.00 CGPA classification scale:
 * - First Class: 4.50 – 5.00
 * - Second Class Upper: 3.50 – 4.49
 * - Second Class Lower: 2.40 – 3.49
 * - Third Class: 1.50 – 2.39 (At Risk)
 * - Pass / Probation: < 1.50 (At Risk)
 */
export function getDegreeClassification(cgpa: number | null): {
  label: DegreeClassification;
  shortLabel: string;
  isAtRisk: boolean;
  tone: 'default' | 'brand' | 'warning' | 'danger';
} {
  if (cgpa === null || !Number.isFinite(cgpa)) {
    return {
      label: 'Unclassified',
      shortLabel: 'Unclassified',
      isAtRisk: false,
      tone: 'default',
    };
  }
  if (cgpa >= 4.5) {
    return {
      label: 'First Class',
      shortLabel: 'First Class',
      isAtRisk: false,
      tone: 'brand',
    };
  }
  if (cgpa >= 3.5) {
    return {
      label: 'Second Class Upper',
      shortLabel: '2:1 Upper',
      isAtRisk: false,
      tone: 'brand',
    };
  }
  if (cgpa >= AT_RISK_CGPA_CUTOFF) {
    return {
      label: 'Second Class Lower',
      shortLabel: '2:2 Lower',
      isAtRisk: false,
      tone: 'default',
    };
  }
  if (cgpa >= 1.5) {
    return {
      label: 'Third Class',
      shortLabel: 'Third Class',
      isAtRisk: true,
      tone: 'warning',
    };
  }
  return {
    label: 'Pass / Probation',
    shortLabel: 'Pass',
    isAtRisk: true,
    tone: 'danger',
  };
}

/**
 * Computes the current academic session using the Nigerian university calendar
 * (new session begins in the second half of the year). Defaults to at least 2026/2027.
 */
export function getCurrentAcademicSession(referenceDate?: Date): string {
  const date = referenceDate ?? new Date();
  const year = date.getFullYear();
  const month = date.getMonth();
  const startYear = month >= 6 ? year : year - 1;
  const effectiveStart = Math.max(2026, startYear);
  return `${effectiveStart}/${effectiveStart + 1}`;
}

/**
 * Returns a descending list of academic sessions for the registration dropdown,
 * pre-populated with the latest sessions (e.g. 2026/2027 down to 2019/2020).
 */
export function getAcademicSessions(referenceDate?: Date): string[] {
  const current = getCurrentAcademicSession(referenceDate);
  const startYear = Number.parseInt(current.split('/')[0] ?? '2026', 10);
  const topYear = Number.isFinite(startYear) ? Math.max(2026, startYear) : 2026;
  const sessions: string[] = [];
  for (let y = topYear; y >= 2019; y -= 1) {
    sessions.push(`${y}/${y + 1}`);
  }
  return sessions;
}

/**
 * Computes the default academic level for a student given admission session and entry mode.
 * Direct Entry (DE) students start at 200 Level in their admission session instead of 100 Level.
 */
export function computeDefaultLevel(
  admissionSession: string,
  entryMode: EntryMode,
  referenceDate?: Date
): '100' | '200' | '300' | '400' {
  const current = getCurrentAcademicSession(referenceDate);
  const currentStart = Number.parseInt(current.split('/')[0] ?? '2026', 10);
  const admMatch = admissionSession.match(/^(\d{4})\/\d{4}$/);
  const admStart = admMatch ? Number.parseInt(admMatch[1], 10) : currentStart;

  const baseLevel = entryMode === 'direct_entry' ? 200 : 100;
  const yearsElapsed = Math.max(0, currentStart - admStart);
  const rawLevel = Math.min(400, Math.max(baseLevel, baseLevel + yearsElapsed * 100));

  return String(rawLevel) as '100' | '200' | '300' | '400';
}

export function formatEntryMode(mode?: string | null): string {
  return mode === 'direct_entry' ? 'Direct Entry (DE)' : 'UTME';
}

/**
 * Nigerian / LASU 5.00 grading scale matching public.calculate_grade in Supabase.
 */
export function calculateGradeFromScore(score: number): {
  grade: GradeLetter;
  gradePoint: number;
  passed: boolean;
} {
  const safe = Number.isFinite(score) ? Math.max(0, Math.min(100, score)) : 0;
  if (safe >= 70) return { grade: 'A', gradePoint: 5, passed: true };
  if (safe >= 60) return { grade: 'B', gradePoint: 4, passed: true };
  if (safe >= 50) return { grade: 'C', gradePoint: 3, passed: true };
  if (safe >= 45) return { grade: 'D', gradePoint: 2, passed: true };
  if (safe >= 40) return { grade: 'E', gradePoint: 1, passed: true };
  return { grade: 'F', gradePoint: 0, passed: false };
}

export type ParsedOcrCourse = {
  course_code: string;
  course_title: string;
  units: number;
  score: number;
  grade: GradeLetter;
  grade_point: number;
  passed: boolean;
};

/**
 * Detects the active academic session and semester from a result slip / broadsheet.
 * Prefers graded semester headers (e.g. "2025/2026 — FIRST SEMESTER") over
 * withheld/admission metadata lines.
 */
export function detectSessionAndSemester(ocrText: string): {
  session?: string;
  semester?: 1 | 2;
} {
  const headerRegex =
    /\b(20\d{2}\s*\/\s*20\d{2})\s*[-–—|:\u2014]?\s*(FIRST|SECOND|1ST|2ND)\s+SEMESTER\b/gi;
  const matches: Array<{ session: string; semester: 1 | 2; index: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = headerRegex.exec(ocrText)) !== null) {
    const cleanSession = m[1].replace(/\s+/g, '');
    const semWord = m[2].toUpperCase();
    const semester: 1 | 2 = semWord === 'SECOND' || semWord === '2ND' ? 2 : 1;
    matches.push({ session: cleanSession, semester, index: m.index });
  }

  if (matches.length > 0) {
    // Prefer a match that is NOT immediately followed by "Results Withheld"
    const nonWithheld = matches.filter((entry) => {
      const lookahead = ocrText.slice(entry.index, entry.index + 200);
      return !/withheld|pending clearance/i.test(lookahead);
    });
    const chosen =
      nonWithheld.length > 0
        ? nonWithheld[nonWithheld.length - 1]
        : matches[matches.length - 1];
    return { session: chosen.session, semester: chosen.semester };
  }

  const lines = ocrText.split(/\r?\n/);
  for (const line of lines) {
    if (/admission|exit/i.test(line)) continue;
    const sessMatch = line.match(/\b(20\d{2}\s*\/\s*20\d{2})\b/);
    if (sessMatch) {
      return { session: sessMatch[1].replace(/\s+/g, '') };
    }
  }

  return {};
}

const IGNORED_COURSE_LINE_RE =
  /\b(SEMESTER\s+SUMMARY|OUTSTANDING\s+COURSES|NOT\s+DONE|FAILED\s+COURSES|WITHHELD|PENDING\s+CLEARANCE|TOTAL\s+UNITS|COURSE\s+CODE)\b/i;

/**
 * Parses course rows from PDF text extraction or OCR output of a LASU result slip.
 * Supports both:
 * 1) LASU Broadsheet table rows:
 *    CSD 027  Computer Application Packages II  2  29.0  68.0  97.0  A  5.00  10.0
 * 2) Standard summary rows:
 *    CSC 301  Data Structures & Algorithms   3   74   A
 *    CSC301 | Operating Systems | 3 | 62 | B
 *    GNS 201  2  35  F
 */
export function parseOcrCourses(ocrText: string): ParsedOcrCourse[] {
  const lines = ocrText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const seen = new Set<string>();
  const courses: ParsedOcrCourse[] = [];

  for (const rawLine of lines) {
    if (IGNORED_COURSE_LINE_RE.test(rawLine)) continue;

    // Normalize common OCR column separators
    const line = rawLine.replace(/[|[\]]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
    const codeMatch = line.match(/\b([A-Z]{2,4})\s*-?\s*(\d{3})\b/i);
    if (!codeMatch) continue;

    const courseCode = `${codeMatch[1].toUpperCase()} ${codeMatch[2]}`;
    const afterCode = line
      .slice((codeMatch.index ?? 0) + codeMatch[0].length)
      .trim();

    if (!afterCode) continue;

    let rawTitle = '';
    let units = 0;
    let score = 0;
    let matchedRow = false;

    // 1. Try LASU broadsheet row: [TITLE] UNIT CA EXAM TOTAL [GRADE] [GP] [POINTS]
    const broadsheetMatch = afterCode.match(
      /^(?:(.*?)\s+)?(\d{1,2})\s+(\d{1,2}(?:\.\d{1,2})?)\s+(\d{1,3}(?:\.\d{1,2})?)\s+(\d{1,3}(?:\.\d{1,2})?)(?:\s+([A-F]))?(?:\s+\d(?:\.\d{1,2})?(?:\s+\d{1,3}(?:\.\d{1,2})?)?)?\s*$/i
    );
    if (broadsheetMatch) {
      const candidateUnits = Number.parseInt(broadsheetMatch[2], 10);
      const candidateCa = Number.parseFloat(broadsheetMatch[3]);
      const candidateExam = Number.parseFloat(broadsheetMatch[4]);
      const candidateTotal = Number.parseFloat(broadsheetMatch[5]);

      if (
        Number.isFinite(candidateUnits) &&
        candidateUnits >= 1 &&
        candidateUnits <= 12 &&
        Number.isFinite(candidateCa) &&
        candidateCa >= 0 &&
        candidateCa <= 100 &&
        Number.isFinite(candidateExam) &&
        candidateExam >= 0 &&
        candidateExam <= 100 &&
        Number.isFinite(candidateTotal) &&
        candidateTotal >= 0 &&
        candidateTotal <= 100
      ) {
        rawTitle = (broadsheetMatch[1] || '').trim();
        units = candidateUnits;
        score = candidateTotal;
        matchedRow = true;
      }
    }

    // 2. Fall back to standard compact row: [TITLE] UNIT SCORE [GRADE] [GP] [POINTS]
    if (!matchedRow) {
      const compactMatch = afterCode.match(
        /^(?:(.*?)\s+)?(\d{1,2})\s+(\d{1,3}(?:\.\d{1,2})?)(?:\s+([A-F])(?:\s+\d(?:\.\d{1,2})?(?:\s+\d{1,3}(?:\.\d{1,2})?)?)?)?\s*$/i
      );
      if (compactMatch) {
        const candidateUnits = Number.parseInt(compactMatch[2], 10);
        const candidateScore = Number.parseFloat(compactMatch[3]);
        if (
          Number.isFinite(candidateUnits) &&
          candidateUnits >= 1 &&
          candidateUnits <= 12 &&
          Number.isFinite(candidateScore) &&
          candidateScore >= 0 &&
          candidateScore <= 100
        ) {
          rawTitle = (compactMatch[1] || '').trim();
          units = candidateUnits;
          score = candidateScore;
          matchedRow = true;
        }
      }
    }

    if (!matchedRow) continue;
    if (seen.has(courseCode)) continue;

    const cleanTitle = rawTitle
      .replace(/^[-:|–—\s]+|[-:|–—\s]+$/g, '')
      .trim();

    const graded = calculateGradeFromScore(score);
    seen.add(courseCode);
    courses.push({
      course_code: courseCode,
      course_title: cleanTitle || `${courseCode} Course`,
      units,
      score,
      grade: graded.grade,
      grade_point: graded.gradePoint,
      passed: graded.passed,
    });
  }

  return courses;
}

export function computeStudentAcademicOverview(
  courses: ResultCourseRow[],
  requiredCredits = 120,
  submissions: StudentAcademicOverview['submissions'] = []
): StudentAcademicOverview {
  const semesterMap = new Map<string, ResultCourseRow[]>();
  for (const c of courses) {
    const key = `${c.session}::${c.semester}`;
    const list = semesterMap.get(key) ?? [];
    list.push(c);
    semesterMap.set(key, list);
  }

  const rawSemesters: SemesterBreakdown[] = Array.from(semesterMap.entries())
    .map(([key, rows]) => {
      const first = rows[0];
      let totalUnits = 0;
      let totalPoints = 0;
      let passedUnits = 0;
      let coursesPassed = 0;
      let carryovers = 0;

      for (const row of rows) {
        totalUnits += row.units;
        totalPoints += row.units * row.grade_point;
        if (row.passed) {
          passedUnits += row.units;
          coursesPassed += 1;
        } else {
          carryovers += 1;
        }
      }

      const gpa = totalUnits > 0 ? Number((totalPoints / totalUnits).toFixed(2)) : 0;
      return {
        key,
        session: first.session,
        semester: first.semester,
        label: `${first.session} · ${first.semester === 1 ? 'First' : 'Second'} Semester`,
        gpa,
        gpa_delta: null,
        total_units: totalUnits,
        passed_units: passedUnits,
        courses_passed: coursesPassed,
        carryovers,
        courses: rows,
      };
    })
    .sort((a, b) => {
      if (a.session !== b.session) return b.session.localeCompare(a.session);
      return b.semester - a.semester;
    });

  // Compute semester-to-semester GPA delta (semesters are sorted newest-first)
  const semesters: SemesterBreakdown[] = rawSemesters.map((sem, idx) => {
    const prev = rawSemesters[idx + 1];
    return {
      ...sem,
      gpa_delta: prev ? Number((sem.gpa - prev.gpa).toFixed(2)) : null,
    };
  });

  let totalUnitsAttempted = 0;
  let totalPointsAll = 0;
  let creditsEarned = 0;
  let coursesPassed = 0;
  const carryoverCourses: ResultCourseRow[] = [];

  // Track latest outcome per course_code so retakes that are passed clear prior carryovers
  const latestByCode = new Map<string, ResultCourseRow>();
  const chronological = [...courses].sort((a, b) => {
    if (a.session !== b.session) return a.session.localeCompare(b.session);
    return a.semester - b.semester;
  });

  for (const row of chronological) {
    totalUnitsAttempted += row.units;
    totalPointsAll += row.units * row.grade_point;
    latestByCode.set(row.course_code.replace(/\s+/g, '').toUpperCase(), row);
  }

  for (const row of latestByCode.values()) {
    if (row.passed) {
      creditsEarned += row.units;
      coursesPassed += 1;
    } else {
      carryoverCourses.push(row);
    }
  }

  const cgpa =
    totalUnitsAttempted > 0
      ? Number((totalPointsAll / totalUnitsAttempted).toFixed(2))
      : null;

  // Cumulative CGPA prior to the most recent semester
  let previousCgpa: number | null = null;
  if (semesters.length >= 2) {
    let priorUnits = 0;
    let priorPoints = 0;
    for (const priorSem of semesters.slice(1)) {
      for (const c of priorSem.courses) {
        priorUnits += c.units;
        priorPoints += c.units * c.grade_point;
      }
    }
    if (priorUnits > 0) {
      previousCgpa = Number((priorPoints / priorUnits).toFixed(2));
    }
  }

  const cgpaDelta =
    cgpa !== null && previousCgpa !== null
      ? Number((cgpa - previousCgpa).toFixed(2))
      : null;

  let cgpaTrend: TrendDirection = 'none';
  if (cgpaDelta !== null) {
    if (cgpaDelta > 0) cgpaTrend = 'up';
    else if (cgpaDelta < 0) cgpaTrend = 'down';
    else cgpaTrend = 'flat';
  }

  const latestSem = semesters[0] ?? null;
  const classification = getDegreeClassification(cgpa);
  const trendAnalysis = computeAcademicTrendAnalysis(semesters, cgpa);

  return {
    cgpa,
    previous_cgpa: previousCgpa,
    cgpa_delta: cgpaDelta,
    cgpa_trend: cgpaTrend,
    trend_label: trendAnalysis.label,
    trend_severity: trendAnalysis.severity,
    trend_summary: trendAnalysis.summary,
    degree_class: classification.label,
    is_at_risk: classification.isAtRisk,
    last_semester_gpa: latestSem ? latestSem.gpa : null,
    last_semester_label: latestSem ? latestSem.label : null,
    last_semester_gpa_delta: latestSem ? latestSem.gpa_delta : null,
    credits_earned: creditsEarned,
    credits_attempted: totalUnitsAttempted,
    credits_required: requiredCredits,
    courses_passed: coursesPassed,
    carryover_count: carryoverCourses.length,
    carryover_courses: carryoverCourses,
    semesters,
    submissions,
  };
}

export function computeAcademicTrendAnalysis(
  semestersNewestFirst: SemesterBreakdown[],
  cgpa: number | null
): {
  label: AcademicTrendLabel;
  severity: AcademicTrendSeverity;
  summary: string;
} {
  if (semestersNewestFirst.length === 0 || cgpa === null) {
    return {
      label: 'Awaiting history',
      severity: 'neutral',
      summary: 'Upload at least two semester transcripts to unlock multi-semester trend detection.',
    };
  }

  if (semestersNewestFirst.length === 1) {
    const only = semestersNewestFirst[0];
    if (cgpa >= 4.5) {
      return {
        label: 'Excellent performance',
        severity: 'brand',
        summary: `Strong baseline GPA (${only.gpa.toFixed(2)}) in First Class standing.`,
      };
    }
    return {
      label: 'Steady',
      severity: only.gpa < AT_RISK_CGPA_CUTOFF ? 'warning' : 'neutral',
      summary: `Baseline semester recorded (${only.gpa.toFixed(2)} GPA). Upload a second semester to track trajectory.`,
    };
  }

  const latest = semestersNewestFirst[0];
  const prev = semestersNewestFirst[1];
  const third = semestersNewestFirst[2];
  const delta = Number((latest.gpa - prev.gpa).toFixed(2));
  const twoConsecutiveDrops =
    third !== undefined && latest.gpa < prev.gpa && prev.gpa < third.gpa;

  if (delta <= -0.5 || (twoConsecutiveDrops && delta <= -0.25)) {
    return {
      label: 'Rapid decline',
      severity: 'danger',
      summary: `Rapid GPA decline (${delta.toFixed(2)} from ${prev.gpa.toFixed(2)} to ${latest.gpa.toFixed(2)}) — immediate advising intervention recommended.`,
    };
  }

  if (delta < -0.05) {
    return {
      label: 'Declining performance',
      severity: 'warning',
      summary: `Semester GPA declined by ${Math.abs(delta).toFixed(2)} (${prev.gpa.toFixed(2)} → ${latest.gpa.toFixed(2)}). Monitor module load and carryovers.`,
    };
  }

  if (cgpa >= 4.5 && latest.gpa >= 4.5 && delta >= 0) {
    return {
      label: 'Excellent performance',
      severity: 'brand',
      summary: `Sustained First Class performance (${cgpa.toFixed(2)} CGPA; latest GPA ${latest.gpa.toFixed(2)}).`,
    };
  }

  if (delta >= 0.1) {
    return {
      label: 'Improvement',
      severity: 'brand',
      summary: `Semester GPA improved by +${delta.toFixed(2)} (${prev.gpa.toFixed(2)} → ${latest.gpa.toFixed(2)}).`,
    };
  }

  if (cgpa >= 4.5) {
    return {
      label: 'Excellent performance',
      severity: 'brand',
      summary: `Consistent First Class standing (${cgpa.toFixed(2)} CGPA).`,
    };
  }

  return {
    label: 'Steady',
    severity: cgpa < AT_RISK_CGPA_CUTOFF ? 'warning' : 'neutral',
    summary: `Steady semester pace (${prev.gpa.toFixed(2)} → ${latest.gpa.toFixed(2)} GPA).`,
  };
}

export function extractMatricNumber(ocrText: string): string {
  const labeled = ocrText.match(
    /(?:MATRICULATION\s+NUMBER|MATRIC\s*(?:NO\.?|NUMBER)?)\s*[:\-#]?\s*([A-Z0-9][A-Z0-9/\-\s]{4,24})/i
  );
  if (labeled?.[1]) {
    const candidate = normalizeMatric(labeled[1].split(/\r?\n/)[0] || '');
    if (candidate && candidate !== 'N/A' && candidate !== 'NA') {
      return candidate;
    }
  }

  const numericNine = ocrText.match(/\b(\d{9,12})\b/);
  if (numericNine?.[1]) {
    return normalizeMatric(numericNine[1]);
  }

  const slashCode = ocrText.match(/\b([A-Z]{2,5}\/\d{2,4}\/[A-Z0-9]{2,8}(?:\/\d{2,6})?)\b/i);
  if (slashCode?.[1]) {
    return normalizeMatric(slashCode[1]);
  }

  return '';
}

export function evaluateResultScanAnomalies(params: {
  ocrText: string;
  expectedMatric: string;
  courses: ParsedOcrCourse[];
  overallCgpa?: number | null;
}): {
  extractedMatric: string;
  matricMatched: boolean;
  computedGpa: number | null;
  faults: ResultScanFault[];
  anomalies: string[];
  validationStatus: 'verified' | 'matric_mismatch' | 'fault_detected' | 'invalid';
  hasAcademicFault: boolean;
} {
  const expected = normalizeMatric(params.expectedMatric || '');
  const extractedMatric = extractMatricNumber(params.ocrText || '');
  const compactText = normalizeMatric(params.ocrText || '');
  const matricMatched = Boolean(expected) && compactText.includes(expected);

  const faults: ResultScanFault[] = [];

  if (!matricMatched) {
    faults.push({
      code: 'MATRIC_MISMATCH',
      severity: 'danger',
      message: extractedMatric
        ? `Matriculation mismatch: document shows ${extractedMatric}, expected ${expected || 'registered matric number'}.`
        : `Matriculation number (${expected || 'missing'}) was not detected in the uploaded PDF.`,
    });
  }

  if (/withheld|pending\s+clearance|cancelled\s+result/i.test(params.ocrText || '')) {
    faults.push({
      code: 'WITHHELD_NOTICE',
      severity: 'warning',
      message: 'Document contains a withheld or pending clearance notice.',
    });
  }

  const validCourses = params.courses.filter(
    (c) => Number.isFinite(c.units) && c.units >= 1 && c.units <= 12
  );
  const invalidUnitCourses = params.courses.filter(
    (c) => !Number.isFinite(c.units) || c.units < 1 || c.units > 12
  );

  if (params.courses.length === 0) {
    faults.push({
      code: 'NO_COURSES_DETECTED',
      severity: 'warning',
      message: 'No graded course rows could be extracted from the uploaded PDF.',
    });
  }

  if (invalidUnitCourses.length > 0) {
    faults.push({
      code: 'INVALID_UNITS',
      severity: 'warning',
      message: `${invalidUnitCourses.length} course row(s) have missing or invalid credit units.`,
    });
  }

  const carryoverCourses = validCourses.filter(
    (c) => c.grade === 'F' || c.score < 40 || !c.passed
  );
  if (carryoverCourses.length > 0) {
    const codes = carryoverCourses.map((c) => c.course_code).join(', ');
    faults.push({
      code: 'CARRYOVER_COURSE',
      severity: 'danger',
      message: `${carryoverCourses.length} failed/carryover course${
        carryoverCourses.length === 1 ? '' : 's'
      } detected (${codes}).`,
    });
  }

  let totalUnits = 0;
  let totalPoints = 0;
  for (const c of validCourses) {
    totalUnits += c.units;
    totalPoints += c.units * c.grade_point;
  }
  const computedGpa =
    totalUnits > 0 ? Number((totalPoints / totalUnits).toFixed(2)) : null;

  if (computedGpa !== null && computedGpa < AT_RISK_CGPA_CUTOFF) {
    faults.push({
      code: 'LOW_GPA',
      severity: 'danger',
      message: `Semester GPA (${computedGpa.toFixed(2)}) is below the 2.40 Second Class Lower threshold.`,
    });
  }

  if (
    params.overallCgpa !== undefined &&
    params.overallCgpa !== null &&
    params.overallCgpa < AT_RISK_CGPA_CUTOFF
  ) {
    faults.push({
      code: 'LOW_CGPA',
      severity: 'danger',
      message: `Cumulative CGPA (${params.overallCgpa.toFixed(2)}) is below the 2.40 Second Class Lower threshold (At Risk).`,
    });
  }

  const anomalies = faults.map((f) => f.message);
  const hasAcademicFault = faults.some(
    (f) =>
      f.code === 'CARRYOVER_COURSE' ||
      f.code === 'LOW_GPA' ||
      f.code === 'LOW_CGPA' ||
      f.code === 'WITHHELD_NOTICE'
  );

  let validationStatus: 'verified' | 'matric_mismatch' | 'fault_detected' | 'invalid' =
    'verified';
  if (!matricMatched) {
    validationStatus = 'matric_mismatch';
  } else if (params.courses.length === 0) {
    validationStatus = 'invalid';
  } else if (faults.length > 0) {
    validationStatus = 'fault_detected';
  }

  return {
    extractedMatric,
    matricMatched,
    computedGpa,
    faults,
    anomalies,
    validationStatus,
    hasAcademicFault,
  };
}

export function buildMinimalPdfTextLines(params: {
  matricNo: string;
  session: string;
  semester: 1 | 2;
  rows: Array<{
    code: string;
    title: string;
    units: number;
    ca: number;
    exam: number;
    total: number;
  }>;
}): string[] {
  const semLabel = params.semester === 2 ? 'SECOND SEMESTER' : 'FIRST SEMESTER';
  const lines = [
    'LAGOS STATE UNIVERSITY',
    'STATEMENT OF ACADEMIC RESULTS',
    `MATRICULATION NUMBER: ${params.matricNo}`,
    `${params.session} - ${semLabel}`,
    'COURSE CODE   COURSE TITLE   UNIT   CA   EXAM   TOTAL   GRADE   GP',
  ];

  for (const row of params.rows) {
    const graded = calculateGradeFromScore(row.total);
    lines.push(
      `${row.code}  ${row.title}  ${row.units}  ${row.ca.toFixed(1)}  ${row.exam.toFixed(
        1
      )}  ${row.total.toFixed(1)}  ${graded.grade}  ${graded.gradePoint.toFixed(2)}`
    );
  }

  return lines;
}


