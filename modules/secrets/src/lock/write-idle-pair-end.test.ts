import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startLockHost } from '../test-utils/start-lock-host.ts';
import { createTestLockClient } from './cipher/test-utils/create-test-lock-client.ts';

test('it lets you set up locks again once you forgot the last locked secret and no passkey has a copy', async () => {
  const host = await startLockHost();

  host.live.add('fern');

  await host.setUp(createTestLockClient(), 'fern', 'code-moss');

  const ref = await host.put('sow-deep-at-dawn');
  const locked = await host.you.act('safe.lock', { refs: [ref] });

  invariant(locked.kind === 'done', locked.kind);

  const subject = locked.sources?.findLast((source) => source.type === 'secrets.secret');

  invariant(subject, 'the lock names the locked version');

  await host.endPasskey('fern');

  const forgotten = await host.you.act('kernel.forget', { subject });

  host.live.add('reed');

  const again = await host.setUp(createTestLockClient(), 'reed', 'code-reed');

  expect({ forgotten: forgotten.kind, again: again.kind }).toStrictEqual({
    forgotten: 'done',
    again: 'done',
  });
});
