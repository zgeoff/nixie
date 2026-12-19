import { expect, test } from 'bun:test';
import { waitForAbort } from './wait-for-abort.ts';

test('it fails once its signal aborts', () => {
  const caller = new AbortController();

  const waiting = waitForAbort(caller.signal);

  caller.abort();

  return expect(waiting).rejects.toThrow('called off');
});
