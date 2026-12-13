import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { toSafeHttpUrl } from './utils';

describe('toSafeHttpUrl', () => {
  it('allows valid http and https URLs', () => {
    assert.equal(
      toSafeHttpUrl('https://github.com/org/repo/issues/1'),
      'https://github.com/org/repo/issues/1',
    );
    assert.equal(
      toSafeHttpUrl('  http://localhost:3000/traces?id=123  '),
      'http://localhost:3000/traces?id=123',
    );
  });

  it('rejects javascript:, data:, vbscript:, and malformed URLs', () => {
    assert.equal(toSafeHttpUrl('javascript:alert(1)'), null);
    assert.equal(toSafeHttpUrl('JAVASCRIPT:alert(document.cookie)'), null);
    assert.equal(toSafeHttpUrl('data:text/html,<script>alert(1)</script>'), null);
    assert.equal(toSafeHttpUrl('vbscript:msgbox(1)'), null);
    assert.equal(toSafeHttpUrl('/relative/path'), null);
    assert.equal(toSafeHttpUrl(''), null);
    assert.equal(toSafeHttpUrl(null), null);
  });
});
