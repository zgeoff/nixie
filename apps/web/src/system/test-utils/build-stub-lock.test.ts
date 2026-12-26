import { expect, mock, test } from 'bun:test';
import { buildStubLock } from './build-stub-lock.ts';

test('it shows the state the test gives and tells its listeners', () => {
  const stub = buildStubLock();
  const onChange = mock<() => void>();

  stub.lock.subscribe(onChange);
  stub.update({ kind: 'locked', isOnItsWay: false });

  expect(stub.lock.readState()).toStrictEqual({ kind: 'locked', isOnItsWay: false });
  expect(onChange).toHaveBeenCalledOnce();
});

test('it counts each press and each check', () => {
  const stub = buildStubLock();

  stub.lock.press();
  stub.lock.check();
  stub.lock.check();

  expect(stub.counts).toStrictEqual({ presses: 1, checks: 2 });
});

test('it is open with nothing to say once a refusal is dismissed', () => {
  const stub = buildStubLock();

  stub.update({ kind: 'open', refusal: { kind: 'no-passkey' } });
  stub.lock.dismissRefusal();

  expect(stub.lock.readState()).toStrictEqual({ kind: 'open', refusal: null });
});
