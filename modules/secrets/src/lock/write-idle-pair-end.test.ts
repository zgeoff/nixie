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
  const view = await host.readView();

  host.live.add('reed');

  const again = await host.setUp(createTestLockClient(), 'reed', 'code-reed');

  const refusal = again.kind === 'refused' ? again.refusal : null;

  expect({
    forgotten: forgotten.kind,
    locked: view.locked,
    copies: view.copies,
    again: again.kind,
    refusal,
  }).toStrictEqual({
    forgotten: 'done',
    locked: 0,
    copies: [],
    again: 'done',
    refusal: null,
  });
});
