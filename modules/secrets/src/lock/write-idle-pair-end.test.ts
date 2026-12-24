import { expect, test } from 'bun:test';
import { waitForQuiet } from '@heynixie/kernel/test-utils';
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

test('it leaves nothing of the locks once you forgot the last locked secret and then ended the last passkey', async () => {
  const host = await startLockHost();

  host.live.add('fern');

  await host.setUp(createTestLockClient(), 'fern', 'code-moss');

  const ref = await host.put('sow-deep-at-dawn');

  await host.lock([ref]);
  await host.forget(ref);
  await host.endPasskey('fern');
  await host.testHost.runWorker('secrets.end-idle-locks');

  const rows = await host.readLockRows();

  expect(rows).toStrictEqual({ pairs: 0, recovery: 0, copies: 0, locks: 0 });
});

test('it leaves nothing of the locks once you ended the last passkey and then forgot the last locked secret', async () => {
  const host = await startLockHost();

  host.live.add('fern');

  await host.setUp(createTestLockClient(), 'fern', 'code-moss');

  const ref = await host.put('sow-deep-at-dawn');

  await host.lock([ref]);
  await host.endPasskey('fern');
  await host.forget(ref);
  await host.testHost.runWorker('secrets.end-idle-locks');

  const rows = await host.readLockRows();

  expect(rows).toStrictEqual({ pairs: 0, recovery: 0, copies: 0, locks: 0 });
});

test('it leaves nothing of the locks once you ended the last passkey and the feature removed the last locked secret', async () => {
  const host = await startLockHost();

  host.live.add('fern');

  await host.setUp(createTestLockClient(), 'fern', 'code-moss');

  const ref = await host.put('sow-deep-at-dawn');

  await host.lock([ref]);
  await host.endPasskey('fern');
  await host.remove(ref);

  const rows = await host.readLockRows();

  expect(rows).toStrictEqual({ pairs: 0, recovery: 0, copies: 0, locks: 0 });
});

test('it ends the pair as soon as a forget leaves it without a use', async () => {
  const host = await startLockHost({ workers: 'running' });

  host.live.add('fern');

  await host.setUp(createTestLockClient(), 'fern', 'code-moss');

  const ref = await host.put('sow-deep-at-dawn');

  await host.lock([ref]);
  await host.endPasskey('fern');
  await host.forget(ref);

  await waitForQuiet();

  const rows = await host.readLockRows();

  expect(rows).toStrictEqual({ pairs: 0, recovery: 0, copies: 0, locks: 0 });
});

test('it keeps the pair while another secret under the same lock is left', async () => {
  const host = await startLockHost();

  host.live.add('fern');

  await host.setUp(createTestLockClient(), 'fern', 'code-moss');

  const gate = await host.put('sow-deep-at-dawn');
  const door = await host.put('water-at-dusk');

  await host.lock([gate, door]);
  await host.endPasskey('fern');
  await host.forget(gate);
  await host.testHost.runWorker('secrets.end-idle-locks');

  host.live.add('reed');

  const again = await host.setUp(createTestLockClient(), 'reed', 'code-reed');
  const rows = await host.readLockRows();

  expect({ rows, again: again.kind }).toStrictEqual({
    rows: { pairs: 1, recovery: 1, copies: 0, locks: 1 },
    again: 'refused',
  });
});

test('it opens a secret that is left with the recovery code, after a forget ended the lock beside it', async () => {
  const host = await startLockHost();

  const client = createTestLockClient();

  host.live.add('fern');

  await host.setUp(client, 'fern', 'code-moss');

  const gate = await host.put('sow-deep-at-dawn');
  const door = await host.put('water-at-dusk');

  await host.lock([gate]);
  await host.lock([door]);
  await host.endPasskey('fern');
  await host.forget(gate);
  await host.testHost.runWorker('secrets.end-idle-locks');

  const view = await host.readView();

  const privateKey = client.openCopy(
    view.recoveryCopy,
    { kind: 'recovery', code: 'code-moss' },
    view.salt,
  );

  invariant(privateKey, 'the code opens the recovery copy');

  host.live.add('reed');

  await host.you.act('secrets.add-lock-copy', {
    publicKeyDigest: view.publicKeyDigest,
    passkeyID: 'reed',
    copy: client.sealCopy(privateKey, { kind: 'passkey', passkeyID: 'reed' }, view.salt),
  });

  const shown = await host.actWithTap(client, 'reed', 'secrets.reveal', { ref: door });
  const rows = await host.readLockRows();

  expect({ rows, shown: shown.result }).toMatchObject({
    rows: { pairs: 1, recovery: 1, copies: 1, locks: 1 },
    shown: { kind: 'done', value: { value: 'water-at-dusk' } },
  });
});

test('it keeps the pair while a passkey has a copy', async () => {
  const host = await startLockHost();

  host.live.add('fern');

  await host.setUp(createTestLockClient(), 'fern', 'code-moss');

  const ref = await host.put('sow-deep-at-dawn');

  await host.lock([ref]);
  await host.forget(ref);
  await host.testHost.runWorker('secrets.end-idle-locks');

  const rows = await host.readLockRows();

  expect(rows).toStrictEqual({ pairs: 1, recovery: 1, copies: 1, locks: 0 });
});

test('it keeps the pair for a secret that is locked as the one before it is forgotten', async () => {
  const host = await startLockHost();

  host.live.add('fern');

  await host.setUp(createTestLockClient(), 'fern', 'code-moss');

  const gate = await host.put('sow-deep-at-dawn');
  const door = await host.put('water-at-dusk');

  await host.lock([gate]);

  await Promise.all([
    host.forget(gate),
    host.lock([door]),
    host.testHost.runWorker('secrets.end-idle-locks'),
  ]);

  await Promise.all([host.endPasskey('fern'), host.testHost.runWorker('secrets.end-idle-locks')]);

  const rows = await host.readLockRows();

  expect(rows).toStrictEqual({ pairs: 1, recovery: 1, copies: 0, locks: 1 });
});

test('it keeps the pair through a pause, and ends it after you resume', async () => {
  const host = await startLockHost({ workers: 'running' });

  host.live.add('fern');

  await host.setUp(createTestLockClient(), 'fern', 'code-moss');

  const ref = await host.put('sow-deep-at-dawn');

  await host.lock([ref]);
  await host.endPasskey('fern');
  await host.you.act('kernel.pause', {});
  await host.forget(ref);

  await waitForQuiet();

  const paused = await host.readLockRows();

  await host.you.act('kernel.resume', {});

  await waitForQuiet();

  const resumed = await host.readLockRows();

  expect({ paused, resumed }).toStrictEqual({
    paused: { pairs: 1, recovery: 1, copies: 0, locks: 1 },
    resumed: { pairs: 0, recovery: 0, copies: 0, locks: 0 },
  });
});

test('it keeps the pair in a restored store until you resume', async () => {
  const host = await startLockHost({ workers: 'running' });

  host.live.add('fern');

  await host.setUp(createTestLockClient(), 'fern', 'code-moss');

  const ref = await host.put('sow-deep-at-dawn');

  await host.lock([ref]);
  await host.endPasskey('fern');
  await host.testHost.writeRestored({ copyID: 'copy-1', takenAtMs: 0 });
  await host.forget(ref);

  await waitForQuiet();

  const held = await host.readLockRows();

  await host.you.act('kernel.resume', {});

  await waitForQuiet();

  const resumed = await host.readLockRows();

  expect({ held, resumed }).toStrictEqual({
    held: { pairs: 1, recovery: 1, copies: 0, locks: 1 },
    resumed: { pairs: 0, recovery: 0, copies: 0, locks: 0 },
  });
});

test('it keeps the pair of a restored store whose secret is still locked, once you resume', async () => {
  const host = await startLockHost({ workers: 'running' });

  host.live.add('fern');

  await host.setUp(createTestLockClient(), 'fern', 'code-moss');

  const ref = await host.put('sow-deep-at-dawn');

  await host.lock([ref]);
  await host.endPasskey('fern');
  await host.testHost.writeRestored({ copyID: 'copy-1', takenAtMs: 0 });
  await host.you.act('kernel.resume', {});

  await waitForQuiet();

  const rows = await host.readLockRows();

  expect(rows).toStrictEqual({ pairs: 1, recovery: 1, copies: 0, locks: 1 });
});

test('it keeps what a locked secret needs while the store lacks its row, which the next start brings back', async () => {
  const host = await startLockHost();

  host.live.add('fern');

  await host.setUp(createTestLockClient(), 'fern', 'code-moss');

  const ref = await host.put('sow-deep-at-dawn');

  await host.lock([ref]);
  await host.skipLockedSecrets();
  await host.endPasskey('fern');
  await host.testHost.runWorker('secrets.end-idle-locks');

  host.live.add('reed');

  const again = await host.setUp(createTestLockClient(), 'reed', 'code-reed');

  await host.restart();

  const rows = await host.readLockRows();
  const locked = await host.readLockedCount();

  expect({ again: again.kind, rows, locked }).toStrictEqual({
    again: 'refused',
    rows: { pairs: 1, recovery: 1, copies: 0, locks: 1 },
    locked: 1,
  });
});
