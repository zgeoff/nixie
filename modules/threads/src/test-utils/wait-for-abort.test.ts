import { expect, test } from 'bun:test';
import { waitForAbort } from './wait-for-abort.ts';

test('it fails once its signal aborts', async () => {
  const controller = new AbortController();

  const waiting = waitForAbort(controller.signal);

  controller.abort();

  await expect(waiting).rejects.toThrow('called off');
});
