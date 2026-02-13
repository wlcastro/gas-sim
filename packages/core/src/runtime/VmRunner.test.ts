// ============================================================
// Tests: VmRunner
// ============================================================

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { runInVm } from './VmRunner';

describe('VmRunner', () => {
  it('executes a simple function and returns its value', () => {
    const ctx = vm.createContext({});
    const result = runInVm('function hello() { return 42; }', ctx, 'hello');
    assert.equal(result.returnValue, 42);
  });

  it('returns undefined when function has no return', () => {
    const ctx = vm.createContext({});
    const result = runInVm('function noReturn() { var x = 1; }', ctx, 'noReturn');
    assert.equal(result.returnValue, undefined);
  });

  it('throws if entry function does not exist', () => {
    const ctx = vm.createContext({});
    assert.throws(
      () => runInVm('function foo() {}', ctx, 'nonexistent'),
      /Function "nonexistent" not found/
    );
  });

  it('lists available functions in error message', () => {
    const ctx = vm.createContext({});
    try {
      runInVm('function alpha() {} function beta() {}', ctx, 'missing');
      assert.fail('Should have thrown');
    } catch (e: any) {
      assert.ok(e.message.includes('alpha'));
      assert.ok(e.message.includes('beta'));
    }
  });

  it('function can access injected context variables', () => {
    const ctx = vm.createContext({
      myService: { getValue: () => 99 },
    });
    const result = runInVm(
      'function test() { return myService.getValue(); }',
      ctx,
      'test'
    );
    assert.equal(result.returnValue, 99);
  });

  it('function can call other functions in the same source', () => {
    const source = `
      function helper() { return 10; }
      function main() { return helper() + 5; }
    `;
    const ctx = vm.createContext({});
    const result = runInVm(source, ctx, 'main');
    assert.equal(result.returnValue, 15);
  });

  it('throws on syntax errors in user code', () => {
    const ctx = vm.createContext({});
    assert.throws(
      () => runInVm('function broken( { }', ctx, 'broken'),
      /SyntaxError|Unexpected/
    );
  });

  it('throws on runtime errors in user code', () => {
    const ctx = vm.createContext({});
    assert.throws(
      () => runInVm('function crash() { throw new Error("boom"); }', ctx, 'crash'),
      /boom/
    );
  });
});
