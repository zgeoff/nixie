import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildLiveStreams } from '../../system/test-utils/build-live-streams.ts';
import { buildMockWireEvent } from '../../system/test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { backupsModule } from './backups-module.ts';
import { buildMockBackups } from './test-utils/build-mock-backups.ts';
import { TestForgetPage } from './test-utils/test-forget-page.tsx';

function setupTest() {
  const stub = buildStubNixie({ 'backups.read': buildMockBackups({ forget: 'complete' }) });
  const streams = buildLiveStreams();
  const nixie = { ...stub.nixie, client: { ...stub.nixie.client, follow: streams.clientFollow } };

  return {
    stub,
    streams,
    open: () => render(<TestForgetPage />, { nixie, modules: [backupsModule] }),
  };
}

test('it never calls a forget complete from an answer that came before the forget', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  ctx.stub.updateValue(
    'backups.read',
    buildMockBackups({ forget: 'complete', notice: { cause: 'late', sinceMs: 1_800_000_000_000 } }),
  );

  const rendered = ctx.open();

  await rendered.findByRole('alert');

  const gate = ctx.stub.hold('backups.read');

  ctx.stub.updateValue('backups.read', buildMockBackups({ forget: 'pending' }));

  await user.click(rendered.getByRole('button', { name: 'Forget' }));

  const early = rendered.queryByText(/^Key backups:/u);

  gate.resolve();

  const line = await rendered.findByText(/^Key backups:/u);

  expect(early).toBeNull();
  expect(line).toHaveTextContent(/^Key backups: pending\./u);
});

test('it asks again for a forget while a read from before the forget is still on its way', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  ctx.stub.hold('backups.read');

  const rendered = ctx.open();

  await waitFor(() => {
    expect(ctx.stub.calls).toHaveLength(1);
  });

  await user.click(rendered.getByRole('button', { name: 'Forget' }));

  await waitFor(() => {
    expect(ctx.stub.calls.map((call) => call.operation)).toStrictEqual([
      'backups.read',
      'backups.read',
    ]);
  });
});

test('it says complete once storage received the backup, with no reload', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  ctx.stub.updateValue('backups.read', buildMockBackups({ forget: 'pending' }));

  const rendered = ctx.open();

  await user.click(rendered.getByRole('button', { name: 'Forget' }));
  await rendered.findByText(/^Key backups: pending\./u);

  await waitFor(() => {
    expect(ctx.streams.opened).toHaveLength(1);
  });

  ctx.stub.updateValue('backups.read', buildMockBackups({ forget: 'complete' }));

  ctx.streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({ eventKind: 'backups.received' }),
  });

  const line = await rendered.findByText(/^Key backups: complete\./u);

  expect(line).toBeInTheDocument();
});

test('it says that nixie could not read the backups when the read fails', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  ctx.stub.updateResult('backups.read', { kind: 'unreachable', operation: 'backups.read' });

  const rendered = ctx.open();

  await user.click(rendered.getByRole('button', { name: 'Forget' }));

  const line = await rendered.findByText(/^Key backups: unknown\./u);

  expect(line).toBeInTheDocument();
});
