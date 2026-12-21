// ============================================================
// Tests: Utilities — argument errors, locale, unimplemented methods
// ============================================================

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { createUtilitiesFactory } from './Utilities';

const date = new Date('2026-01-15T13:05:09.007Z');

describe('Utilities.formatDate arguments', () => {
  const en = createUtilitiesFactory('en_GB');
  // Calls with the wrong arity or types, as a GAS script could make them.
  const formatDate = en.formatDate as (...args: unknown[]) => string;

  const cases: Array<[string, unknown[], string]> = [
    ['an empty format', [date, 'UTC', ''], 'Invalid argument: format. Should be of type: String'],
    ['a null format', [date, 'UTC', null], 'Invalid argument: format. Should be of type: String'],
    ['an empty time zone', [date, '', 'yyyy'], 'Invalid argument: timeZone. Should be of type: String'],
    ['a null time zone', [date, null, 'yyyy'], 'Invalid argument: timeZone. Should be of type: String'],
    ['an undefined time zone', [date, undefined, 'yyyy'], 'Invalid argument: timeZone. Should be of type: String'],
    ['a null date', [null, 'UTC', 'yyyy'], 'Invalid argument: date. Should be of type: Date'],
    ['a string date', ['2026-01-15', 'UTC', 'yyyy'],
      "The parameters (String,String,String) don't match the method signature for Utilities.formatDate."],
    ['a number date', [0, 'UTC', 'yyyy'],
      "The parameters (number,String,String) don't match the method signature for Utilities.formatDate."],
    ['a single argument', [date],
      "The parameters ((class)) don't match the method signature for Utilities.formatDate."],
  ];
  for (const [what, args, message] of cases) {
    it(`throws an Exception for ${what}`, () => {
      assert.throws(() => formatDate(...args), { name: 'Exception', message });
    });
  }

  it('formats an Invalid Date as the epoch', () => {
    assert.equal(en.formatDate(new Date('x'), 'UTC', 'yyyy'), '1970');
  });

  it('turns a number format into a string', () => {
    assert.equal(formatDate(date, 'UTC', 2026), '2026');
  });

  it('reads String(e) as "Exception: <message>"', () => {
    try {
      en.formatDate(date, 'UTC', 'q');
      assert.fail('expected an exception');
    } catch (e) {
      assert.equal(String(e), 'Exception: Invalid argument: q');
    }
  });

  it('accepts a Date from another realm', () => {
    const foreign = runInNewContext('new Date("2026-01-15T13:05:09.007Z")');
    assert.equal(en.formatDate(foreign, 'UTC', 'yyyy-MM-dd'), '2026-01-15');
  });
});

describe('Utilities.formatDate messages in Portuguese', () => {
  const pt = createUtilitiesFactory('pt_BR');
  const formatDate = pt.formatDate as (...args: unknown[]) => string;

  it('uses the pt_BR texts that Apps Script uses', () => {
    assert.throws(() => formatDate(date, 'UTC', 'q'), { message: 'Argumento inválido: q' });
    assert.throws(() => formatDate(date, '', 'yyyy'), {
      message: 'Argumento inválido: timeZone. Este argumento deveria ser do tipo: String',
    });
    assert.throws(() => formatDate(0, 'UTC', 'yyyy'), {
      message: 'Os parâmetros (number,String,String) não correspondem à assinatura de método para Utilities.formatDate.',
    });
  });

  it('still formats in English', () => {
    assert.equal(pt.formatDate(date, 'UTC', 'EEEE, MMMM d'), 'Thursday, January 15');
  });
});

describe('Utilities methods not implemented yet', () => {
  const utilities = createUtilitiesFactory('en_US');
  for (const method of ['getUuid', 'sleep', 'base64Encode', 'newBlob'] as const) {
    it(`throws for ${method}()`, () => {
      assert.throws(() => utilities[method](), {
        message: `[gas-sim] Utilities.${method}() is not implemented yet.`,
      });
    });
  }
});
