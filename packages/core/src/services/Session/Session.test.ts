// ============================================================
// Tests: Session — script time zone, locale, unimplemented methods
// ============================================================

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createSessionFactory, machineLocale } from './Session';

describe('Session', () => {
  it('returns the script time zone exactly as configured', () => {
    const session = createSessionFactory('America/Sao_Paulo');
    assert.equal(session.getScriptTimeZone(), 'America/Sao_Paulo');
    assert.equal(session.getTimeZone(), 'America/Sao_Paulo');
  });

  it('returns the machine locale in the GAS form', () => {
    const locale = createSessionFactory('Etc/GMT').getActiveUserLocale();
    assert.equal(locale, machineLocale());
    assert.match(locale, /^[a-z]{2,3}(_[A-Z]{2}|_\d{3})?$/);
  });

  for (const method of ['getActiveUser', 'getEffectiveUser', 'getTemporaryActiveUserKey', 'getUser'] as const) {
    it(`throws for ${method}(), which is not implemented yet`, () => {
      const session = createSessionFactory('Etc/GMT');
      assert.throws(() => session[method](), {
        message: `[gas-sim] Session.${method}() is not implemented yet.`,
      });
    });
  }
});
