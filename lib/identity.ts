export function normalizeMatric(value: string) { return value.trim().toUpperCase().replace(/\s+/g, ''); }
/** Internal bridge for Supabase email/password; never displayed, emailed, or accepted as user input. */
export function studentAuthEmail(matricNo: string) { return `${encodeURIComponent(normalizeMatric(matricNo)).replace(/%/g, '-')}@students.lasu.local`; }
