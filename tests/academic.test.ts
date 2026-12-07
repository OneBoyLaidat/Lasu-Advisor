import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateGradeFromScore,
  COHORT_LEVELS,
  computeAcademicTrendAnalysis,
  computeDefaultLevel,
  computeStudentAcademicOverview,
  detectSessionAndSemester,
  formatEntryMode,
  getAcademicSessions,
  getCurrentAcademicSession,
  getDegreeClassification,
  parseOcrCourses,
} from '../lib/academic';

test('includes 2026/2027 as the latest academic session in descending order', () => {
  const sessions = getAcademicSessions(new Date('2026-12-04T12:00:00Z'));
  assert.equal(getCurrentAcademicSession(new Date('2026-12-04T12:00:00Z')), '2026/2027');
  assert.equal(sessions[0], '2026/2027');
  assert.ok(sessions.includes('2025/2026'));
  assert.ok(sessions.includes('2019/2020'));
});

test('places Direct Entry (DE) students at 200 Level and caps all cohorts at 400 Level', () => {
  const ref = new Date('2026-12-04T12:00:00Z');
  assert.deepEqual([...COHORT_LEVELS], [100, 200, 300, 400]);
  assert.equal(computeDefaultLevel('2026/2027', 'direct_entry', ref), '200');
  assert.equal(computeDefaultLevel('2026/2027', 'utme', ref), '100');
  assert.equal(computeDefaultLevel('2025/2026', 'direct_entry', ref), '300');
  assert.equal(computeDefaultLevel('2025/2026', 'utme', ref), '200');
  assert.equal(computeDefaultLevel('2021/2022', 'utme', ref), '400');
  assert.equal(computeDefaultLevel('2021/2022', 'direct_entry', ref), '400');
});

test('formats entry mode labels clearly', () => {
  assert.equal(formatEntryMode('direct_entry'), 'Direct Entry (DE)');
  assert.equal(formatEntryMode('utme'), 'UTME');
  assert.equal(formatEntryMode(null), 'UTME');
});

test('calculates Nigerian 5-point grades and carryover status accurately', () => {
  assert.deepEqual(calculateGradeFromScore(78), { grade: 'A', gradePoint: 5, passed: true });
  assert.deepEqual(calculateGradeFromScore(64), { grade: 'B', gradePoint: 4, passed: true });
  assert.deepEqual(calculateGradeFromScore(52), { grade: 'C', gradePoint: 3, passed: true });
  assert.deepEqual(calculateGradeFromScore(47), { grade: 'D', gradePoint: 2, passed: true });
  assert.deepEqual(calculateGradeFromScore(41), { grade: 'E', gradePoint: 1, passed: true });
  assert.deepEqual(calculateGradeFromScore(32), { grade: 'F', gradePoint: 0, passed: false });
});

test('parses structured course rows from OCR result slip text', () => {
  const sample = [
    'LAGOS STATE UNIVERSITY',
    'MATRIC NO: CSC/26/0001',
    'CSC 301 Data Structures and Algorithms 3 75 A',
    'CSC305 | Operating Systems | 3 | 34 | F',
    'GNS 301 2 62 B',
  ].join('\n');

  const rows = parseOcrCourses(sample);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].course_code, 'CSC 301');
  assert.equal(rows[0].grade, 'A');
  assert.equal(rows[1].course_code, 'CSC 305');
  assert.equal(rows[1].passed, false);
  assert.equal(rows[2].course_code, 'GNS 301');
  assert.equal(rows[2].units, 2);
});

test('parses LASU PDF broadsheet table rows (UNIT CA EXAM TOTAL GRADE GP POINTS) and ignores withheld/summary lines', () => {
  const broadsheetText = [
    'LAGOS STATE UNIVERSITY',
    'SESSION OF ADMISSION 2024/2025',
    'Outstanding Courses (Not Done / Registered)',
    'CMD 013 CSD 018 CPD 021 CSD 021 CSD 023 CSD 025',
    '2024/2025 — FIRST SEMESTER',
    'Results Withheld Pending Clearance',
    '2025/2026 — FIRST SEMESTER | TNU: 4 | TCP: 20 | GPA: 5.00',
    'COURSE CODE COURSE TITLE UNIT CA (30) EXAM (70) TOTAL GRADE GP POINTS (CP)',
    'CSD 027 Computer Application Packages II 2 29.0 68.0 97.0 A 5.00 10.0',
    'CSD 029 Computer Systems Troubleshooting 2 28.0 50.0 78.0 A 5.00 10.0',
    'SEMESTER SUMMARY: 4 — GPA: 5.00 20',
  ].join('\n');

  const rows = parseOcrCourses(broadsheetText);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].course_code, 'CSD 027');
  assert.equal(rows[0].course_title, 'Computer Application Packages II');
  assert.equal(rows[0].units, 2);
  assert.equal(rows[0].score, 97);
  assert.equal(rows[0].grade, 'A');

  assert.equal(rows[1].course_code, 'CSD 029');
  assert.equal(rows[1].units, 2);
  assert.equal(rows[1].score, 78);
  assert.equal(rows[1].grade, 'A');

  const detected = detectSessionAndSemester(broadsheetText);
  assert.equal(detected.session, '2025/2026');
  assert.equal(detected.semester, 1);
});

test('computes CGPA, credits earned, carryovers, courses passed, and per-semester breakdowns', () => {
  const overview = computeStudentAcademicOverview(
    [
      {
        id: '1',
        course_code: 'CSC 201',
        course_title: 'Programming II',
        units: 3,
        score: 74,
        grade: 'A',
        grade_point: 5,
        passed: true,
        session: '2025/2026',
        semester: 1,
      },
      {
        id: '2',
        course_code: 'CSC 203',
        course_title: 'Discrete Structures',
        units: 3,
        score: 36,
        grade: 'F',
        grade_point: 0,
        passed: false,
        session: '2025/2026',
        semester: 1,
      },
      {
        id: '3',
        course_code: 'CSC 202',
        course_title: 'Computer Architecture',
        units: 3,
        score: 64,
        grade: 'B',
        grade_point: 4,
        passed: true,
        session: '2025/2026',
        semester: 2,
      },
    ],
    120
  );

  assert.equal(overview.cgpa, 3.0);
  assert.equal(overview.previous_cgpa, 2.5);
  assert.equal(overview.cgpa_delta, 0.5);
  assert.equal(overview.cgpa_trend, 'up');
  assert.equal(overview.degree_class, 'Second Class Lower');
  assert.equal(overview.is_at_risk, false);
  assert.equal(overview.last_semester_gpa, 4.0);
  assert.equal(overview.last_semester_gpa_delta, 1.5);
  assert.equal(overview.credits_earned, 6);
  assert.equal(overview.credits_required, 120);
  assert.equal(overview.courses_passed, 2);
  assert.equal(overview.carryover_count, 1);
  assert.equal(overview.semesters.length, 2);
  assert.equal(overview.semesters[0].label, '2025/2026 · Second Semester');
  assert.equal(overview.semesters[0].gpa, 4.0);
  assert.equal(overview.semesters[0].gpa_delta, 1.5);
  assert.equal(overview.semesters[1].gpa, 2.5);
  assert.equal(overview.semesters[1].gpa_delta, null);
});

test('classifies Nigerian 5.00 degree classes and flags anything below 2.40 as at risk', () => {
  assert.equal(getDegreeClassification(4.72).label, 'First Class');
  assert.equal(getDegreeClassification(4.72).isAtRisk, false);

  assert.equal(getDegreeClassification(3.85).label, 'Second Class Upper');
  assert.equal(getDegreeClassification(3.85).isAtRisk, false);

  assert.equal(getDegreeClassification(2.4).label, 'Second Class Lower');
  assert.equal(getDegreeClassification(2.4).isAtRisk, false);

  assert.equal(getDegreeClassification(2.39).label, 'Third Class');
  assert.equal(getDegreeClassification(2.39).isAtRisk, true);

  assert.equal(getDegreeClassification(1.2).label, 'Pass / Probation');
  assert.equal(getDegreeClassification(1.2).isAtRisk, true);

  assert.equal(getDegreeClassification(null).label, 'Unclassified');
  assert.equal(getDegreeClassification(null).isAtRisk, false);
});

test('detects CGPA drop and marks student at risk when falling below Second Class Lower', () => {
  const dropped = computeStudentAcademicOverview([
    {
      id: 's1',
      course_code: 'CSC 101',
      course_title: 'Intro CS',
      units: 3,
      score: 62,
      grade: 'B',
      grade_point: 4,
      passed: true,
      session: '2024/2025',
      semester: 1,
    },
    {
      id: 's2',
      course_code: 'CSC 102',
      course_title: 'Algorithms',
      units: 3,
      score: 30,
      grade: 'F',
      grade_point: 0,
      passed: false,
      session: '2024/2025',
      semester: 2,
    },
  ]);

  assert.equal(dropped.previous_cgpa, 4.0);
  assert.equal(dropped.cgpa, 2.0);
  assert.equal(dropped.cgpa_delta, -2.0);
  assert.equal(dropped.cgpa_trend, 'down');
  assert.equal(dropped.degree_class, 'Third Class');
  assert.equal(dropped.is_at_risk, true);
  assert.equal(dropped.last_semester_gpa, 0);
  assert.equal(dropped.last_semester_gpa_delta, -4.0);
  assert.equal(dropped.trend_label, 'Rapid decline');
  assert.equal(dropped.trend_severity, 'danger');
});

test('computes multi-semester trend categories accurately', () => {
  const makeSem = (gpa: number, idx: number) => ({
    key: `2025/2026::${idx}`,
    session: '2025/2026',
    semester: (idx === 1 ? 1 : 2) as 1 | 2,
    label: `Sem ${idx}`,
    gpa,
    gpa_delta: null,
    total_units: 12,
    passed_units: 12,
    courses_passed: 4,
    carryovers: 0,
    courses: [],
  });

  const rapid = computeAcademicTrendAnalysis([makeSem(2.1, 2), makeSem(3.1, 1)], 2.6);
  assert.equal(rapid.label, 'Rapid decline');
  assert.equal(rapid.severity, 'danger');

  const declining = computeAcademicTrendAnalysis([makeSem(3.0, 2), makeSem(3.25, 1)], 3.12);
  assert.equal(declining.label, 'Declining performance');
  assert.equal(declining.severity, 'warning');

  const improved = computeAcademicTrendAnalysis([makeSem(3.8, 2), makeSem(3.2, 1)], 3.5);
  assert.equal(improved.label, 'Improvement');
  assert.equal(improved.severity, 'brand');

  const excellent = computeAcademicTrendAnalysis([makeSem(4.75, 2), makeSem(4.65, 1)], 4.7);
  assert.equal(excellent.label, 'Excellent performance');
  assert.equal(excellent.severity, 'brand');

  const steady = computeAcademicTrendAnalysis([makeSem(3.4, 2), makeSem(3.4, 1)], 3.4);
  assert.equal(steady.label, 'Steady');
});

