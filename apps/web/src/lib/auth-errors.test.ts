import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getAuthErrorMessage, stripLoginSuccessParam } from './auth-errors';

describe('getAuthErrorMessage', () => {
  it('maps all known sanitized backend error codes to user-friendly messages', () => {
    const knownCodes = [
      'access_denied',
      'oauth_not_configured',
      'oauth_failed',
      'invalid_state',
      'expired_state',
      'account_conflict',
      'no_verified_email',
      'no_code',
    ];

    for (const code of knownCodes) {
      const msg = getAuthErrorMessage(code);
      assert.ok(msg && msg.length > 10, `Expected non-empty message for ${code}`);
      assert.notEqual(msg, code);
    }
  });

  it('never exposes raw or unknown backend error strings to users', () => {
    const rawMsg = 'PrismaClientKnownRequestError: P2002 unique constraint failed';
    const result = getAuthErrorMessage(rawMsg);
    assert.equal(
      result,
      'GitHub authentication could not be completed. Please try again.',
    );
    assert.equal(getAuthErrorMessage(null), null);
    assert.equal(getAuthErrorMessage('   '), null);
  });
});

describe('stripLoginSuccessParam', () => {
  it('removes login=success while preserving other query parameters and hash', () => {
    assert.equal(stripLoginSuccessParam('/', '?login=success'), '/');
    assert.equal(
      stripLoginSuccessParam('/', '?login=success&tab=traces', '#top'),
      '/?tab=traces#top',
    );
  });

  it('returns null when login=success is not present', () => {
    assert.equal(stripLoginSuccessParam('/', ''), null);
    assert.equal(stripLoginSuccessParam('/', '?tab=incidents'), null);
  });
});
