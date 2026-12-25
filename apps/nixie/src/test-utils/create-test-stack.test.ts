import { expect, onTestFinished, test } from 'bun:test';
import { createTestStack } from './create-test-stack.ts';

function setupTest() {
  const stack = createTestStack();
  const disposed: string[] = [];
  const host = { name: 'host' };

  stack.defer(() => {
    disposed.push('folder');
  });

  stack.defer(() => {
    disposed.push(host.name);
  });

  return { disposed, host: new WeakRef(host) };
}

test('it disposes the last thing deferred first once the test ends, and keeps none of it', () => {
  const ctx = setupTest();

  // Bun runs these callbacks first in, first out, so this one sees what the stack did.
  onTestFinished(() => {
    Bun.gc(true);

    expect({ disposed: ctx.disposed, kept: ctx.host.deref() }).toStrictEqual({
      disposed: ['host', 'folder'],
      kept: undefined,
    });
  });

  expect(ctx.disposed).toStrictEqual([]);
});
