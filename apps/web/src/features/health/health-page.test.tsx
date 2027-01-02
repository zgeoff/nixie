import { expect, test } from 'bun:test';
import type { OutputOf } from '@heynixie/contract';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { HealthPage } from './health-page.tsx';

function setupTest(report: Omit<OutputOf<'health.read'>, 'issues'>) {
  const stub = buildStubNixie({ 'health.read': { ...report, issues: [] } });
  const page = renderWithRouter(<HealthPage />, { nixie: stub.nixie });

  return {
    stub,
    page,
    readLines: (name: string) =>
      [...page.getByLabelText(name, { selector: 'dl' }).querySelectorAll('dt')].map((term) => [
        term.textContent,
        term.nextElementSibling?.textContent,
      ]),
  };
}

test('it draws the note of each part as written under its name, and no part that has none', async () => {
  const ctx = setupTest({
    status: 'ready',
    parts: [
      { part: 'store', isReady: true },
      { part: 'mail', isReady: true, note: 'Last mail read: 4 Mar 2031, 11:12.' },
      { part: 'models', isReady: true, note: 'The orchard plan: signed in.' },
      { part: 'greenhouse', isReady: true, note: 'eGrow vents: shut.' },
    ],
  });

  await ctx.page.findByText('Last mail read: 4 Mar 2031, 11:12.');

  expect({
    lines: ctx.readLines('Notes from ready checks'),
    headings: ctx.page.getAllByRole('heading').map((heading) => heading.textContent),
  }).toStrictEqual({
    lines: [
      ['Mail', 'Last mail read: 4 Mar 2031, 11:12.'],
      ['Models', 'The orchard plan: signed in.'],
      ['Greenhouse', 'eGrow vents: shut.'],
    ],
    headings: ['Health', 'Notes from ready checks'],
  });
});

test('it names each part that is not ready with its reason, apart from the notes', async () => {
  const ctx = setupTest({
    status: 'degraded',
    parts: [
      { part: 'store', isReady: true },
      { part: 'disk', isReady: false, reason: 'the volume that holds nixie.db is 93% full' },
      {
        part: 'files',
        isReady: false,
        reason: '2 files are missing from the folder. Put the folder back.',
      },
      { part: 'models', isReady: true, note: 'No plan is signed in.' },
    ],
  });

  await ctx.page.findByRole('heading', { name: 'Not ready' });

  expect({
    notes: ctx.readLines('Notes from ready checks'),
    failing: ctx.readLines('Not ready'),
  }).toStrictEqual({
    notes: [['Models', 'No plan is signed in.']],
    failing: [
      ['Disk', 'The volume that holds nixie.db is 93% full'],
      ['Files', '2 files are missing from the folder. Put the folder back.'],
    ],
  });
});

test('it draws no list of notes while no part has one', async () => {
  const ctx = setupTest({
    status: 'degraded',
    parts: [{ part: 'models', isReady: false, reason: 'not checked yet' }],
  });

  await ctx.page.findByRole('heading', { name: 'Not ready' });

  const labels = [...ctx.page.container.querySelectorAll('dl')].map((list) =>
    list.getAttribute('aria-label'),
  );

  expect(labels).toStrictEqual(['Not ready']);
});

test('it asks you to reload when the read fails', async () => {
  const ctx = setupTest({ status: 'ready', parts: [] });

  ctx.stub.loseAnswer('health.read');

  const alert = await ctx.page.findByRole('alert');

  expect(alert.textContent).toBe('The health report did not load. Reload to try again.');
});

test('it says that it reads the health until nixie answers', async () => {
  const ctx = setupTest({ status: 'ready', parts: [] });
  const gate = ctx.stub.hold('health.read');

  const waiting = await ctx.page.findByText('Reading the health report…');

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

  expect(ctx.page.queryByRole('heading', { name: 'Not ready' })).toBeNull();
});

test('it lets you read the names behind the count without hovering', async () => {
  const ctx = setupTest({
    status: 'ready',
    parts: [
      { part: 'greenhouse', isReady: true },
      { part: 'shed', isReady: true },
    ],
  });

  const user = userEvent.setup();

  await ctx.page.findByText('2 of 2 ready');
  await user.click(ctx.page.getByText('Ready checks'));

  expect(ctx.page.getByRole('list', { name: 'Ready checks' })).toHaveTextContent('GreenhouseShed');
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
  expect(alert).toHaveTextContent('Showing the previous report.');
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

  expect(waiting).toBeDisabled();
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

test('it leaves ready checks with notes visible and expands only the others', async () => {
  const ctx = setupTest({
    status: 'ready',
    parts: [
      { part: 'water', isReady: true, note: 'Water was topped up.' },
      { part: 'pump', isReady: true },
    ],
  });

  const user = userEvent.setup();

  await ctx.page.findByText('Water was topped up.');
  await user.click(ctx.page.getByText('Other ready checks'));

  expect(ctx.page.getByRole('list', { name: 'Other ready checks' })).toHaveTextContent(/^Pump$/u);
});
