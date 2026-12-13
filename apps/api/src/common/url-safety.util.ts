/**
 * Validates and normalizes an external HTTP/HTTPS URL, rejecting dangerous schemes
 * such as `javascript:`, `data:`, `vbscript:`, or `file:`.
 */
export function sanitizeHttpUrl(
  raw: unknown,
  options?: { allowBareHostname?: boolean },
): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const hasExplicitScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed);
  let candidate = trimmed;

  if (hasExplicitScheme) {
    if (!/^https?:\/\//i.test(trimmed)) {
      return null;
    }
  } else if (options?.allowBareHostname) {
    if (trimmed.startsWith('//') || /\s/.test(trimmed)) {
      return null;
    }
    candidate = `https://${trimmed}`;
  } else {
    return null;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString().replace(/\/$/, trimmed.endsWith('/') ? '/' : '');
  } catch {
    return null;
  }
}
