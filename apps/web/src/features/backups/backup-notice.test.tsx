import { expect, test } from 'bun:test';
import { act, waitFor } from '@testing-library/react';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../../system/test-utils/build-stub-timer.ts';
import { render } from '../../system/test-utils/render.tsx';
import { BackupNotice } from './backup-notice.tsx';
import { buildMockBackups } from './test-utils/build-mock-backups.ts';

function setupTest() {
  const timer = buildStubTimer();
  const stub = buildStubNixie({ 'backups.read': buildMockBackups() });

  return {
    stub,
    timer,
    open: () =>
      render(<BackupNotice />, {
        nixie: { ...stub.nixie, now: timer.now, startTimer: timer.startTimer },
      }),
  };
}

test.each([
  [
    'a failed backup',
    'failed',
    /^nixie found a failed backup at .+\. nixie keeps its data, and the next backup tries again within the backup interval\.$/u,
  ],
  [
    'a backup with no upload within the interval',
    'late',
    /^nixie found at .+ that a backup had not uploaded within the backup interval\. Check that the backup job runs\.$/u,
  ],
] as const)('it shows the notice of %s', async (_what, cause, text) => {
  const ctx = setupTest();

  ctx.stub.updateValue(
    'backups.read',
    buildMockBackups({ notice: { cause, sinceMs: 1_800_000_000_000 } }),
  );

  const notice = await ctx.open().findByRole('alert');

  expect(notice).toHaveTextContent(text);
});

test('it shows a notice that rises while the page is open, with no event and no reload', async () => {
  const ctx = setupTest();
  const rendered = ctx.open();

  await waitFor(() => {
    expect(ctx.stub.calls).toHaveLength(1);
  });

  ctx.stub.updateValue(
    'backups.read',
    buildMockBackups({ notice: { cause: 'late', sinceMs: 1_800_000_000_000 } }),
  );

  act(() => {
    ctx.timer.advance(60_000);
  });

  const notice = await rendered.findByRole('alert');

  expect(notice).toHaveTextContent(/^nixie found at /u);
});

test('it goes once storage has received a backup', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue(
    'backups.read',
    buildMockBackups({ notice: { cause: 'late', sinceMs: 1_800_000_000_000 } }),
  );

  const notice = await ctx.open().findByRole('alert');

  ctx.stub.updateValue('backups.read', buildMockBackups());

  act(() => {
    ctx.timer.advance(60_000);
  });

  await waitFor(() => {
    expect(notice).not.toBeInTheDocument();
  });
});

test('it says nothing with backups off', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('backups.read', { state: 'off' });

  const rendered = ctx.open();

  await waitFor(() => {
    expect(ctx.stub.calls).toHaveLength(1);
  });

  expect(rendered.container).toBeEmptyDOMElement();
});
