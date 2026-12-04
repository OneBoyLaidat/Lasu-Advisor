import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateGradeFromScore,
  computeDefaultLevel,
  computeStudentAcademicOverview,
  formatEntryMode,
  getAcademicSessions,
  getCurrentAcademicSession,
  parseOcrCourses,
} from '../lib/academic';

test('includes 2026/2027 as the latest academic session in descending order', () => {
  const sessions = getAcademicSessions(new Date('2026-12-04T12:00:00Z'));
  assert.equal(getCurrentAcademicSession(new Date('2026-12-04T12:00:00Z')), '2026/2027');
  assert.equal(sessions[0], '2026/2027');
  assert.ok(sessions.includes('2025/2026'));
  assert.ok(sessions.includes('2019/2020'));
});

test('places Direct Entry (DE) students at 200 Level for the 2026/2027 admission session', () => {
  const ref = new Date('2026-12-04T12:00:00Z');
  assert.equal(computeDefaultLevel('2026/2027', 'direct_entry', ref), '200');
  assert.equal(computeDefaultLevel('2026/2027', 'utme', ref), '100');
  assert.equal(computeDefaultLevel('2025/2026', 'direct_entry', ref), '300');
  assert.equal(computeDefaultLevel('2025/2026', 'utme', ref), '200');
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
  assert.equal(overview.credits_earned, 6);
  assert.equal(overview.credits_required, 120);
  assert.equal(overview.courses_passed, 2);
  assert.equal(overview.carryover_count, 1);
  assert.equal(overview.semesters.length, 2);
  assert.equal(overview.semesters[0].label, '2025/2026 · Second Semester');
  assert.equal(overview.semesters[0].gpa, 4.0);
  assert.equal(overview.semesters[1].gpa, 2.5);
});
