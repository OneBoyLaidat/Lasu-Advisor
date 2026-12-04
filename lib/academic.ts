import type {
  ResultCourseRow,
  SemesterBreakdown,
  StudentAcademicOverview,
} from './types';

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
): '100' | '200' | '300' | '400' | '500' {
  const current = getCurrentAcademicSession(referenceDate);
  const currentStart = Number.parseInt(current.split('/')[0] ?? '2026', 10);
  const admMatch = admissionSession.match(/^(\d{4})\/\d{4}$/);
  const admStart = admMatch ? Number.parseInt(admMatch[1], 10) : currentStart;

  const baseLevel = entryMode === 'direct_entry' ? 200 : 100;
  const yearsElapsed = Math.max(0, currentStart - admStart);
  const rawLevel = Math.min(500, Math.max(baseLevel, baseLevel + yearsElapsed * 100));

  return String(rawLevel) as '100' | '200' | '300' | '400' | '500';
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
 * Parses course rows from OCR text extracted from a university result slip.
 * Recognizes formats such as:
 *   CSC 301  Data Structures & Algorithms   3   74   A
 *   CSC301 | Operating Systems | 3 | 62 | B
 *   GNS 201  2  35  F
 */
export function parseOcrCourses(ocrText: string): ParsedOcrCourse[] {
  const lines = ocrText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const seen = new Set<string>();
  const courses: ParsedOcrCourse[] = [];

  for (const line of lines) {
    const codeMatch = line.match(/\b([A-Z]{2,4})\s*-?\s*(\d{3})\b/i);
    if (!codeMatch) continue;

    const courseCode = `${codeMatch[1].toUpperCase()} ${codeMatch[2]}`;
    if (seen.has(courseCode)) continue;

    const afterCode = line
      .slice((codeMatch.index ?? 0) + codeMatch[0].length)
      .replace(/[|]+/g, ' ')
      .trim();

    // Look for trailing numbers (units + score, optionally followed by grade letter)
    const numericMatch = afterCode.match(
      /^(?:(.*?)\s+)?(\d{1,2})\s+(\d{1,3}(?:\.\d{1,2})?)\s*([A-F])?\b/i
    );
    if (!numericMatch) continue;

    const rawTitle = (numericMatch[1] || '')
      .replace(/^[-:|–—\s]+|[-:|–—\s]+$/g, '')
      .trim();
    const units = Number.parseInt(numericMatch[2], 10);
    const score = Number.parseFloat(numericMatch[3]);

    if (!Number.isFinite(units) || units < 1 || units > 12) continue;
    if (!Number.isFinite(score) || score < 0 || score > 100) continue;

    const graded = calculateGradeFromScore(score);
    seen.add(courseCode);
    courses.push({
      course_code: courseCode,
      course_title: rawTitle || `${courseCode} Course`,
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

  const semesters: SemesterBreakdown[] = Array.from(semesterMap.entries())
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

  return {
    cgpa,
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

export function deriveFallbackAccessCode(seed: string): string {
  const clean = seed.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const suffix = (clean.slice(0, 6) || 'PORTAL').padEnd(6, '0');
  return `LASU-${suffix}`;
}
