const OAUTH_ERROR_MESSAGES: Record<string, string> = {
  access_denied:
    'GitHub authorization was cancelled. You can try again or sign in with email.',
  no_code:
    'GitHub authorization was cancelled. You can try again or sign in with email.',
  oauth_not_configured:
    'GitHub sign-in is not currently configured. Please sign in with your email and password.',
  oauth_failed:
    'GitHub authentication could not be completed. Please try again.',
  invalid_state:
    'Your GitHub sign-in session could not be verified. Please start again.',
  expired_state:
    'Your GitHub sign-in session expired. Please try again.',
  account_conflict:
    'An account with this email already exists or this GitHub account is linked to another user. Sign in with your original method.',
  no_verified_email:
    'A verified email address is required on your GitHub account to sign in.',
};

/**
 * Maps sanitized backend OAuth error codes to user-friendly messages.
 * Never exposes raw exception text or arbitrary query values.
 */
export function getAuthErrorMessage(errorCode: string | null): string | null {
  if (!errorCode) return null;
  const normalized = errorCode.trim().toLowerCase();
  if (!normalized) return null;
  return OAUTH_ERROR_MESSAGES[normalized] ?? OAUTH_ERROR_MESSAGES.oauth_failed;
}

/**
 * Removes `login=success` from the current URL query string while preserving
 * any other search parameters and hash fragments.
 */
export function stripLoginSuccessParam(
  pathname: string,
  search: string,
  hash = '',
): string | null {
  const params = new URLSearchParams(search);
  if (params.get('login') !== 'success') {
    return null;
  }
  params.delete('login');
  const query = params.toString();
  return `${pathname}${query ? `?${query}` : ''}${hash}`;
}
