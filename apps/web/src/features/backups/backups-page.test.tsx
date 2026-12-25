import { expect, test } from 'bun:test';
import userEvent from '@testing-library/user-event';
import { LiveProvider } from '../../system/live/live-provider.tsx';
import { buildLiveStreams } from '../../system/test-utils/build-live-streams.ts';
import { buildMockWireEvent } from '../../system/test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { backupsModule } from './backups-module.ts';
import { BackupsPage } from './backups-page.tsx';
import { buildMockBackups } from './test-utils/build-mock-backups.ts';
import type { BackupsRead } from './types.ts';

function setupTest(backups: BackupsRead) {
  const streams = buildLiveStreams();
  const stub = buildStubNixie({ 'backups.read': backups, 'backups.stage': { kind: 'asked' } });

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <BackupsPage />
    </LiveProvider>,
    {
      nixie: { ...stub.nixie, client: { ...stub.nixie.client, follow: streams.clientFollow } },
      modules: [backupsModule],
    },
  );

  return {
    stub,
    rendered,
    user: userEvent.setup(),

    // Changes what nixie answers, and tells the page of it.
    update: (next: BackupsRead, eventKind: string) => {
      stub.updateValue('backups.read', next);
      streams.opened[0]?.push({ kind: 'event', event: buildMockWireEvent({ eventKind }) });
    },
    readText: async (name: string) => {
      const region = await rendered.findByRole('region', { name });

      return [...region.querySelectorAll('p')].map((line) => line.textContent);
    },
  };
}

test('it asks for a backup, and shows the copy that waits once nixie made it', async () => {
  const ctx = setupTest(buildMockBackups());

  const button = await ctx.rendered.findByRole('button', { name: 'Back up now' });

  await ctx.user.click(button);
  await ctx.rendered.findByText('nixie makes a copy now, and the backup job sends it to storage.');

  ctx.update(
    buildMockBackups({ waiting: { set: 42, stagedAtMs: 1_800_000_000_000 } }),
    'backups.staged',
  );

  await ctx.rendered.findByText(/^Copy 42 has waited for the backup job since /u);

  expect(ctx.rendered.queryByRole('status')).toBeNull();

  expect(ctx.stub.calls.filter((call) => call.operation === 'backups.stage')).toStrictEqual([
    { operation: 'backups.stage', input: {}, clientActionID: expect.any(String) },
  ]);
});

test.each([
  [{ code: 'set-waits', set: 42 }, 'Nothing changed: a copy already waits for the backup job.'],
  [
    { code: 'restore-waits' },
    'Nothing changed: resume nixie first, because it waits for you after the restore.',
  ],
  [{ code: 'off' }, 'Nothing changed: backups are off.'],
] as const)('it says why nixie takes no backup now: %j', async (refusal, text) => {
  const ctx = setupTest(buildMockBackups());

  ctx.stub.updateResult('backups.stage', { kind: 'refused', actionID: 'action-1', refusal });

  const button = await ctx.rendered.findByRole('button', { name: 'Back up now' });

  await ctx.user.click(button);

  const alert = await ctx.rendered.findByRole('alert');

  expect(alert).toHaveTextContent(text);
});

test('it says that nothing is backed up while a restore waits, and not what storage received', async () => {
  const ctx = setupTest(buildMockBackups({ lastReceivedAtMs: null, waitsForResume: true }));

  const lines = await ctx.readText('Last backup');

  expect(lines).toStrictEqual(['Nothing is backed up until you resume nixie after the restore.']);
});

test('it says of a new nixie that storage has received no backup, and none was checked', async () => {
  const ctx = setupTest(buildMockBackups({ lastReceivedAtMs: null }));

  const received = await ctx.readText('Last backup');
  const checked = await ctx.readText('Last check');

  expect({ received, checked }).toStrictEqual({
    received: ['Storage has received no backup yet.'],
    checked: ['nixie has checked no stored backup yet. It checks the newest one every 30 days.'],
  });
});

test('it says after a resume which copy nixie came back from, and that nothing was stored or checked since', async () => {
  const restored = { lastReceivedAtMs: null, restoredCopyTakenAtMs: 1_800_000_000_000 };
  const ctx = setupTest(buildMockBackups({ ...restored, waitsForResume: true }));

  await ctx.rendered.findByText('Nothing is backed up until you resume nixie after the restore.');

  ctx.update(buildMockBackups(restored), 'kernel.released');

  await ctx.rendered.findByText(/^Storage has received no backup since nixie was restored\./u);

  const received = await ctx.readText('Last backup');
  const checked = await ctx.readText('Last check');

  expect({ received, checked }).toStrictEqual({
    received: [
      expect.stringMatching(
        /^Storage has received no backup since nixie was restored\. nixie was restored from a backup taken on .*2027.*\.$/u,
      ),
    ],
    checked: [
      'nixie has checked no stored backup since it was restored. It checks the newest one every 30 days.',
    ],
  });
});

test('it gives the time of the first backup after a restore, and no longer names the copy', async () => {
  const ctx = setupTest(
    buildMockBackups({
      lastReceivedAtMs: 1_800_000_000_000,
      restoredCopyTakenAtMs: 1_700_000_000_000,
    }),
  );

  const lines = await ctx.readText('Last backup');

  expect(lines).toStrictEqual([
    expect.stringMatching(/^Storage last received a backup on [^.]+\.$/u),
  ]);
});

test('it says when storage last received a backup, what waits, and why the newest failed', async () => {
  const ctx = setupTest(
    buildMockBackups({
      lastReceivedAtMs: null,
      waiting: { set: 42, stagedAtMs: 1_800_000_000_000 },
      failure: 'no room',
    }),
  );

  const lines = await ctx.readText('Last backup');

  expect(lines).toStrictEqual([
    'Storage has received no backup yet.',
    expect.stringMatching(/^Copy 42 has waited for the backup job since .+\.$/u),
    'The newest backup failed: no room',
  ]);
});

test.each([
  ['no check yet', null, /^nixie has checked no stored backup yet\./u],
  [
    'one that opened',
    { outcome: 'opens', atMs: 1_800_000_000_000 },
    /^nixie checked .+, and it opened\.$/u,
  ],
  [
    'one that did not open',
    { outcome: 'broken', atMs: 1_800_000_000_000 },
    /^nixie checked .+, and it didn't open\./u,
  ],
  [
    'one that the job never fetched',
    { outcome: 'no-answer', atMs: 1_800_000_000_000 },
    /because the backup job didn't fetch it\./u,
  ],
] as const)('it says how the last check went: %s', async (_what, lastCheck, text) => {
  const ctx = setupTest(buildMockBackups({ lastCheck }));

  const lines = await ctx.readText('Last check');

  expect(lines).toStrictEqual([expect.stringMatching(text)]);
});

test('it says that what you forgot is still in older backups, as soon as you forgot it', async () => {
  const ctx = setupTest(buildMockBackups());

  await ctx.rendered.findByText('No backup in storage can open it.');

  ctx.update(buildMockBackups({ forget: 'pending' }), 'events.erased');

  await expect(
    ctx.rendered.findByText('Older backups still hold it. The next backup takes it out.'),
  ).resolves.toBeInTheDocument();
});

test('it says that no backup holds the root key', async () => {
  const ctx = setupTest(buildMockBackups());

  const lines = await ctx.readText('The root key');

  expect(lines).toStrictEqual([
    expect.stringMatching(
      /^No backup holds nixie's root key, and you can't restore one without it\./u,
    ),
  ]);
});

test('it says that backups are off, and offers none', async () => {
  const ctx = setupTest({ state: 'off' });

  await ctx.rendered.findByText('Backups are off, so nixie makes no copy of what it holds.');

  expect(
    ctx.rendered.getByText('Copies you made by hand may still hold what you forgot.'),
  ).toBeInTheDocument();

  expect(ctx.rendered.queryByRole('button', { name: 'Back up now' })).toBeNull();
});

test('it loads again when you ask after a failed read', async () => {
  const ctx = setupTest(buildMockBackups());

  ctx.stub.updateResult('backups.read', { kind: 'unreachable', operation: 'backups.read' });

  const again = await ctx.rendered.findByRole('button', { name: 'Load them again' });

  ctx.stub.updateValue('backups.read', buildMockBackups());

  await ctx.user.click(again);

  await expect(
    ctx.rendered.findByRole('button', { name: 'Back up now' }),
  ).resolves.toBeInTheDocument();
});
