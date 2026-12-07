import { buildMinimalPdfTextLines } from './academic';

const utf8Encoder = new TextEncoder();

function utf8ByteLength(str: string): number {
  return utf8Encoder.encode(str).byteLength;
}

/**
 * Builds a valid single-page PDF-1.4 byte buffer containing selectable Helvetica text lines.
 * Isomorphic (browser + Node) for deterministic automated tests and free dummy result PDF downloads.
 */
export function buildMinimalPdfBuffer(lines: string[]): Uint8Array {
  const escapePdfText = (input: string) =>
    input
      .replace(/\\/g, '\\\\')
      .replace(/\(/g, '\\(')
      .replace(/\)/g, '\\)')
      .replace(/[^\x20-\x7E]/g, ' ');

  const textOps = ['BT', '/F1 11 Tf', '48 760 Td', '15 TL'];
  lines.forEach((line, idx) => {
    const escaped = escapePdfText(line);
    if (idx === 0) {
      textOps.push(`(${escaped}) Tj`);
    } else {
      textOps.push(`T* (${escaped}) Tj`);
    }
  });
  textOps.push('ET');
  const streamBody = `${textOps.join('\n')}\n`;

  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    `5 0 obj\n<< /Length ${utf8ByteLength(streamBody)} >>\nstream\n${streamBody}endstream\nendobj\n`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(utf8ByteLength(pdf));
    pdf += obj;
  }

  const xrefOffset = utf8ByteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return utf8Encoder.encode(pdf);
}

export function buildDummyTranscriptFixtures(studentMatric: string) {
  const passingLines = buildMinimalPdfTextLines({
    matricNo: studentMatric,
    session: '2025/2026',
    semester: 1,
    rows: [
      { code: 'CSC 301', title: 'Data Structures & Algorithms', units: 3, ca: 24, exam: 54, total: 78 },
      { code: 'CSC 303', title: 'Computer Architecture', units: 3, ca: 21, exam: 44, total: 65 },
      { code: 'GNS 301', title: 'Entrepreneurship Studies', units: 2, ca: 20, exam: 42, total: 62 },
    ],
  });

  const mismatchedLines = buildMinimalPdfTextLines({
    matricNo: 'CSC/99/9999',
    session: '2025/2026',
    semester: 1,
    rows: [
      { code: 'CSC 301', title: 'Data Structures & Algorithms', units: 3, ca: 24, exam: 54, total: 78 },
    ],
  });

  const faultLines = buildMinimalPdfTextLines({
    matricNo: studentMatric,
    session: '2025/2026',
    semester: 2,
    rows: [
      { code: 'CSC 302', title: 'Operating Systems', units: 3, ca: 10, exam: 21, total: 31 },
      { code: 'CSC 304', title: 'Automata & Computability', units: 3, ca: 12, exam: 29, total: 41 },
      { code: 'CSC 306', title: 'Compiler Construction', units: 3, ca: 15, exam: 30, total: 45 },
    ],
  });

  return {
    validPassing: {
      fileName: 'sample-passing-result.pdf',
      lines: passingLines,
      pdfBytes: buildMinimalPdfBuffer(passingLines),
    },
    mismatchedMatric: {
      fileName: 'sample-mismatched-matric.pdf',
      lines: mismatchedLines,
      pdfBytes: buildMinimalPdfBuffer(mismatchedLines),
    },
    academicFault: {
      fileName: 'sample-academic-fault.pdf',
      lines: faultLines,
      pdfBytes: buildMinimalPdfBuffer(faultLines),
    },
  };
}
