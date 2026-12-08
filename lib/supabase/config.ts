export type SupabasePublicConfig =
  | { configured: true; url: string; publishableKey: string }
  | { configured: false };

const PLACEHOLDER_HOST_RE = /your[_-]?project\.supabase\.co/i;

export function getSupabaseConfig(): SupabasePublicConfig {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? '';
  const publishableKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ?? '';

  if (!url || !publishableKey) {
    return { configured: false };
  }

  try {
    const parsed = new URL(url);
    if (
      (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') ||
      PLACEHOLDER_HOST_RE.test(parsed.hostname)
    ) {
      return { configured: false };
    }
  } catch {
    return { configured: false };
  }

  return { configured: true, url, publishableKey };
}

export function hasSupabaseAuthCookie(
  cookiesList: ReadonlyArray<{ name: string }>
): boolean {
  return cookiesList.some((cookie) => cookie.name.startsWith('sb-'));
}

export async function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  fallback: T
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const safePromise = promise.catch(() => fallback);
  const timeoutPromise = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms);
  });

  try {
    return await Promise.race([safePromise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
