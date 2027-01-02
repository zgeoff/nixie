import { expect, test } from 'bun:test';
import type { OutputOf } from '@heynixie/contract';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { HealthPage } from './health-page.tsx';

function setupTest(report: Omit<OutputOf<'health.read'>, 'issues'>) {
  const stub = buildStubNixie({ 'health.read': { ...report, issues: [] } });
  const page = renderWithRouter(<HealthPage />, { nixie: stub.nixie });

  return { stub, page };
}

test('it puts problems first and distinguishes notes from failures in one visible list', async () => {
  const ctx = setupTest({
    status: 'degraded',
    parts: [
      { part: 'store', isReady: true },
      { part: 'models', isReady: true, note: 'No plan is signed in.' },
      { part: 'disk', isReady: false, reason: 'the volume is full' },
      { part: 'files', isReady: false, reason: '2 files are missing.' },
      { part: 'greenhouse', isReady: true, note: 'eGrow vents: shut.' },
    ],
  });

  const list = await ctx.page.findByRole('list', { name: 'Health checks' });

  expect([...list.children].map((row) => row.textContent)).toStrictEqual([
    'DiskThe volume is fullNot ready',
    'Files2 files are missing.Not ready',
    'ModelsNo plan is signed in.Ready',
    'GreenhouseeGrow vents: shut.Ready',
    'StoreReady',
  ]);
});

test('it offers the read again when it fails', async () => {
  const ctx = setupTest({ status: 'ready', parts: [] });

  ctx.stub.loseAnswer('health.read');

  const alert = await ctx.page.findByRole('alert');

  expect(alert).toHaveTextContent('The health report did not load.');
  expect(ctx.page.getByRole('button', { name: 'Try again' })).toBeEnabled();
});

test('it says that it reads the health until nixie answers', async () => {
  const ctx = setupTest({ status: 'ready', parts: [] });
  const gate = ctx.stub.hold('health.read');

  const waiting = await ctx.page.findByText('Loading the health report…');

  gate.resolve();

  expect(waiting).toBeInTheDocument();
});

test('it refreshes the count and clears a resolved problem when you check again', async () => {
  const ctx = setupTest({
    status: 'degraded',
    parts: [
      { part: 'files', isReady: false, reason: 'waiting for disk' },
      { part: 'models', isReady: true },
    ],
  });

  const user = userEvent.setup();

  await ctx.page.findByText('1 of 2 ready');

  ctx.stub.updateValue('health.read', {
    issues: [],
    status: 'ready',
    parts: [
      { part: 'files', isReady: true },
      { part: 'models', isReady: true },
    ],
  });

  await user.click(ctx.page.getByRole('button', { name: 'Reload' }));
  await ctx.page.findByText('2 of 2 ready');

  expect(ctx.page.queryByText('Not ready')).toBeNull();
});

test('it lets you read the names behind the count without hovering', async () => {
  const ctx = setupTest({
    status: 'ready',
    parts: [
      { part: 'greenhouse', isReady: true },
      { part: 'shed', isReady: true },
    ],
  });

  await ctx.page.findByText('2 of 2 ready');

  expect(ctx.page.getByText('Greenhouse')).toBeVisible();
  expect(ctx.page.getByText('Shed')).toBeVisible();
});

test.each([
  { status: 'ready', summary: 'nixie is ready' },
  { status: 'degraded', summary: 'nixie is running with problems' },
  { status: 'unready', summary: 'nixie is not ready' },
] as const)('it shows the reported $status status independently of the count', async (scenario) => {
  const ctx = setupTest({
    status: scenario.status,
    parts: [
      { part: 'water', isReady: true },
      { part: 'pump', isReady: false, reason: 'waiting for power' },
    ],
  });

  await ctx.page.findByText('1 of 2 ready');

  expect(ctx.page.getByRole('status')).toHaveTextContent(scenario.summary);
});

test('it keeps the previous report visible and marks it as old when a reload fails', async () => {
  const ctx = setupTest({
    status: 'unready',
    parts: [{ part: 'pump', isReady: false, reason: 'waiting for power' }],
  });

  const user = userEvent.setup();

  await ctx.page.findByText('Waiting for power');

  ctx.stub.loseAnswer('health.read');

  await user.click(ctx.page.getByRole('button', { name: 'Reload' }));

  const alert = await ctx.page.findByRole('alert');

  expect(ctx.page.getByText('Waiting for power')).toBeInTheDocument();
  expect(alert).toHaveTextContent('This is the previous one.');
});

test('it shows the reported status even when no checks ran and reloads the report', async () => {
  const ctx = setupTest({ status: 'ready', parts: [] });
  const user = userEvent.setup();

  await ctx.page.findByText('No checks reported.');

  expect(ctx.page.getByRole('status')).toHaveTextContent('nixie reports ready');

  ctx.stub.updateValue('health.read', {
    status: 'ready',
    issues: [],
    parts: [{ part: 'pump', isReady: true }],
  });

  await user.click(ctx.page.getByRole('button', { name: 'Reload' }));

  const summary = await ctx.page.findByText('1 of 1 ready');

  expect(summary).toBeInTheDocument();
});

test('it keeps the last result on screen during a reload', async () => {
  const ctx = setupTest({
    status: 'ready',
    parts: [{ part: 'pump', isReady: true }],
  });

  const user = userEvent.setup();

  await ctx.page.findByText('1 of 1 ready');

  const gate = ctx.stub.hold('health.read');

  await user.click(ctx.page.getByRole('button', { name: 'Reload' }));

  const waiting = await ctx.page.findByRole('button', { name: 'Reloading…' });

  gate.resolve();

  expect(waiting).toHaveAttribute('aria-disabled', 'true');
  expect(ctx.page.getByText('1 of 1 ready')).toBeInTheDocument();
});

test('it removes the previous report warning and shows the new result on retry', async () => {
  const ctx = setupTest({
    status: 'unready',
    parts: [{ part: 'pump', isReady: false, reason: 'waiting for power' }],
  });

  const user = userEvent.setup();

  await ctx.page.findByText('Waiting for power');

  ctx.stub.loseAnswer('health.read');

  await user.click(ctx.page.getByRole('button', { name: 'Reload' }));
  await ctx.page.findByRole('alert');

  ctx.stub.updateValue('health.read', {
    status: 'ready',
    issues: [],
    parts: [{ part: 'pump', isReady: true }],
  });

  await user.click(ctx.page.getByRole('button', { name: 'Reload' }));
  await ctx.page.findByText('1 of 1 ready');

  expect(ctx.page.queryByRole('alert')).toBeNull();
});
