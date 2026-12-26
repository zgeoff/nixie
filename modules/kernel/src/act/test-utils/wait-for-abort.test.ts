import { expect, test } from 'bun:test';
import { waitForAbort } from './wait-for-abort.ts';

test('it fails once its signal aborts', async () => {
  const caller = new AbortController();

  const waiting = waitForAbort(caller.signal);

  caller.abort();

  await expect(waiting).toReject();
});
