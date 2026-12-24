import { expect, test } from 'bun:test';
import { act, waitFor } from '@testing-library/react';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../../system/test-utils/build-stub-timer.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { BackupNotice } from './backup-notice.tsx';
import { buildMockBackups } from './test-utils/build-mock-backups.ts';

function setupTest() {
  const timer = buildStubTimer();
  const stub = buildStubNixie({ 'backups.read': buildMockBackups() });

  return {
    stub,
    timer,
    open: () =>
      renderWithRouter(
        <>
          <BackupNotice />
          <p>The page</p>
        </>,
        { nixie: { ...stub.nixie, now: timer.now, startTimer: timer.startTimer } },
      ),
  };
}

test.each([
  [
    'a failed backup',
    { notice: { cause: 'failed', sinceMs: 1_800_000_000_000 } },
    /^Backups have failed since .+\. nixie keeps its data, and tries again with the next one\. See your backups$/u,
  ],
  [
    'a backup that nothing sent to storage in time',
    { notice: { cause: 'late', sinceMs: 1_800_000_000_000 } },
    /^A backup has been late since .+, because nothing sent it to storage\. Check that the backup job runs\. See your backups$/u,
  ],
  [
    'a stored backup that failed its check',
    { notice: { cause: 'check', sinceMs: 1_800_000_000_000 } },
    /^The check of your newest backup has failed since .+\. See your backups$/u,
  ],
  [
    'a late backup while a restore waits for you, and blames no job',
    { notice: { cause: 'late', sinceMs: 1_800_000_000_000 }, waitsForResume: true },
    /^nixie makes no backup until you resume it after the restore\. Do you want a later backup from storage instead\? .+ See your backups$/u,
  ],
  [
    'the backups that a resume ends, while a restore waits for you',
    { waitsForResume: true },
    /^Do you want a later backup from storage instead\? Restore it before you resume, as the backup guide says\. Soon after you resume, nixie replaces the keys in storage, and the later backups there can never be opened again\. See your backups$/u,
  ],
] as const)('it tells of %s, and links to the page', async (_what, backups, text) => {
  const ctx = setupTest();

  ctx.stub.updateValue('backups.read', buildMockBackups(backups));

  const rendered = ctx.open();

  const notice = await rendered.findByRole('alert');

  expect(notice).toHaveTextContent(text);

  expect(rendered.getByRole('link', { name: 'See your backups' })).toHaveAttribute(
    'href',
    '/backups',
  );
});

test('it comes once a backup is late and goes once one is stored, with no event', async () => {
  const ctx = setupTest();
  const rendered = ctx.open();

  await rendered.findByText('The page');

  const early = rendered.queryByRole('alert');

  ctx.stub.updateValue(
    'backups.read',
    buildMockBackups({ notice: { cause: 'late', sinceMs: 1_800_000_000_000 } }),
  );

  act(() => {
    ctx.timer.advance(60_000);
  });

  const notice = await rendered.findByRole('alert');

  ctx.stub.updateValue('backups.read', buildMockBackups());

  act(() => {
    ctx.timer.advance(60_000);
  });

  await waitFor(() => {
    expect(notice).not.toBeInTheDocument();
  });

  expect(early).toBeNull();
});

test('it links the warning to the backup guide, and warns of nothing once you have resumed nixie', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('backups.read', buildMockBackups({ waitsForResume: true }));

  const rendered = ctx.open();

  const warning = await rendered.findByRole('alert');

  const guide = rendered.getByRole('link', { name: 'as the backup guide says' });

  ctx.stub.updateValue('backups.read', buildMockBackups());

  act(() => {
    ctx.timer.advance(60_000);
  });

  await waitFor(() => {
    expect(warning).not.toBeInTheDocument();
  });

  expect(guide).toHaveAttribute(
    'href',
    expect.stringMatching(/\/backup-and-restore\.md#go-forward-to-a-later-backup$/u),
  );
});

test('it says nothing with backups off', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('backups.read', { state: 'off' });

  const rendered = ctx.open();

  await rendered.findByText('The page');

  expect(rendered.queryByRole('alert')).toBeNull();
});
