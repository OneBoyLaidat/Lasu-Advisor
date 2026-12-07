import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  evaluateResultScanAnomalies,
  extractMatricNumber,
  parseOcrCourses,
} from '../lib/academic';
import { buildDummyTranscriptFixtures } from '../lib/pdf-test-fixtures';

async function extractTextFromPdfBytes(bytes: Uint8Array): Promise<string> {
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(bytes),
    standardFontDataUrl: `${path.join(process.cwd(), 'node_modules/pdfjs-dist/standard_fonts')}/`,
    useWorkerFetch: false,
    isEvalSupported: false,
  }).promise;

  const pageLines: string[] = [];
  for (let p = 1; p <= doc.numPages; p += 1) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    const rows = new Map<number, Array<{ x: number; str: string }>>();
    for (const raw of tc.items) {
      const item = raw as { str?: string; transform?: number[] };
      if (typeof item.str !== 'string' || !item.str.trim() || !Array.isArray(item.transform)) {
        continue;
      }
      const y = Math.round((item.transform[5] ?? 0) / 3) * 3;
      const x = item.transform[4] ?? 0;
      const bucket = rows.get(y) ?? [];
      bucket.push({ x, str: item.str });
      rows.set(y, bucket);
    }
    const text = Array.from(rows.keys())
      .sort((a, b) => b - a)
      .map((y) =>
        (rows.get(y) ?? [])
          .sort((a, b) => a.x - b.x)
          .map((c) => c.str)
          .join('  ')
      )
      .join('\n');
    pageLines.push(text);
  }
  if (typeof doc.cleanup === 'function') {
    await doc.cleanup();
  }
  return pageLines.join('\n');
}

test('generates valid dummy PDF buffers and validates passing, mismatched, and academic-fault transcripts end-to-end', async () => {
  const studentMatric = 'CSC/24/0102';
  const fixtures = buildDummyTranscriptFixtures(studentMatric);

  assert.ok(fixtures.validPassing.pdfBytes instanceof Uint8Array);
  const passingHeader = new TextDecoder().decode(
    fixtures.validPassing.pdfBytes.slice(0, 8)
  );
  assert.equal(passingHeader, '%PDF-1.4');

  // 1. Valid passing transcript PDF
  const passingText = await extractTextFromPdfBytes(fixtures.validPassing.pdfBytes);
  const passingCourses = parseOcrCourses(passingText);
  const passingEval = evaluateResultScanAnomalies({
    ocrText: passingText,
    expectedMatric: studentMatric,
    courses: passingCourses,
  });

  assert.equal(passingCourses.length, 3);
  assert.equal(passingEval.matricMatched, true);
  assert.equal(passingEval.extractedMatric, 'CSC/24/0102');
  assert.equal(passingEval.validationStatus, 'verified');
  assert.equal(passingEval.hasAcademicFault, false);
  assert.equal(passingEval.faults.length, 0);
  assert.ok((passingEval.computedGpa ?? 0) >= 4.0);

  // 2. Mismatched matriculation PDF
  const mismatchText = await extractTextFromPdfBytes(fixtures.mismatchedMatric.pdfBytes);
  const mismatchCourses = parseOcrCourses(mismatchText);
  const mismatchEval = evaluateResultScanAnomalies({
    ocrText: mismatchText,
    expectedMatric: studentMatric,
    courses: mismatchCourses,
  });

  assert.equal(mismatchEval.matricMatched, false);
  assert.equal(mismatchEval.extractedMatric, 'CSC/99/9999');
  assert.equal(mismatchEval.validationStatus, 'matric_mismatch');
  assert.ok(mismatchEval.faults.some((f) => f.code === 'MATRIC_MISMATCH'));

  // 3. Academic fault PDF (carryover F + semester GPA < 2.40)
  const faultText = await extractTextFromPdfBytes(fixtures.academicFault.pdfBytes);
  const faultCourses = parseOcrCourses(faultText);
  const faultEval = evaluateResultScanAnomalies({
    ocrText: faultText,
    expectedMatric: studentMatric,
    courses: faultCourses,
    overallCgpa: 1.85,
  });

  assert.equal(faultEval.matricMatched, true);
  assert.equal(faultEval.validationStatus, 'fault_detected');
  assert.equal(faultEval.hasAcademicFault, true);
  assert.ok(faultEval.faults.some((f) => f.code === 'CARRYOVER_COURSE'));
  assert.ok(faultEval.faults.some((f) => f.code === 'LOW_GPA'));
  assert.ok(faultEval.faults.some((f) => f.code === 'LOW_CGPA'));
});

test('extracts numeric 9-digit and slash-format matriculation numbers and flags withheld notices', () => {
  assert.equal(extractMatricNumber('MATRICULATION NUMBER: 240591008'), '240591008');
  assert.equal(extractMatricNumber('MATRIC NO: N/A\n230591021'), '230591021');
  assert.equal(extractMatricNumber('Student ID: LASU/2025/CSC/042'), 'LASU/2025/CSC/042');

  const withheldEval = evaluateResultScanAnomalies({
    ocrText: 'MATRIC NO: 240591008\nResults Withheld Pending Clearance',
    expectedMatric: '240591008',
    courses: [],
  });
  assert.equal(withheldEval.matricMatched, true);
  assert.equal(withheldEval.validationStatus, 'invalid');
  assert.ok(withheldEval.faults.some((f) => f.code === 'WITHHELD_NOTICE'));
  assert.ok(withheldEval.faults.some((f) => f.code === 'NO_COURSES_DETECTED'));
});
