import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { createTestStack } from '../../test-utils/create-test-stack.ts';
import { writeInstalledStore } from '../../test-utils/write-installed-store.ts';
import { systemIDs } from '../system-ids.ts';
import { signInDevice } from './sign-in-device.ts';
import { startInlineNixie } from './start-inline-nixie.ts';

async function setupTest() {
  const stack = createTestStack();
  const folder = mkdtempSync(join(tmpdir(), 'nixie-sign-in-'));

  stack.defer(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const store = await writeInstalledStore(folder);

  const started = await startInlineNixie(
    { ...store, homeZone: 'UTC' },
    {
      clock: systemClock,
      ids: systemIDs,
      log: throwHookFailure,
    },
  );

  invariant(started.kind === 'started', 'the host did not start');

  stack.defer(async () => {
    await started.nixie.stop({ graceMs: 0 });
  });

  return { nixie: started.nixie };
}

test('it signs a device in, whose token then checks as its live session', async () => {
  const ctx = await setupTest();
  const phone = await signInDevice(ctx.nixie, 'phone');
  const checked = await ctx.nixie.devices.sessions.check(phone.token, { for: 'call' });

  expect(checked).toStrictEqual({
    kind: 'live',
    sessionID: phone.sessionID,
    sessionKind: 'app',
    lock: 'open',
  });
});
