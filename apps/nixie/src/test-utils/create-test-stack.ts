import { onTestFinished } from 'bun:test';

// A stack that the test's end disposes. Bun 1.5 keeps each onTestFinished callback, and all it can
// reach, until the process ends. This one reaches only the stack, which lets go of what it disposed.
// One written beside a host keeps the host, and every request of its test.
export function createTestStack(): AsyncDisposableStack {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  return stack;
}
