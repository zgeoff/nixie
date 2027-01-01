import { expect, test } from 'bun:test';
import { waitForStub } from './wait-for-stub.ts';

test('it stops when the caller gives a stub no time to answer', async () => {
  await expect(waitForStub(() => {}, { timeoutMs: 0 })).rejects.toThrow(/timed out after 0 ms/u);
});
