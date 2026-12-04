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
