import { expect, test } from 'bun:test';
import { pickSandboxRuntime } from './pick-sandbox-runtime.ts';

test('it names no runtime when nothing runs in a sandbox', () => {
  expect(pickSandboxRuntime({})).toBeNull();
});
