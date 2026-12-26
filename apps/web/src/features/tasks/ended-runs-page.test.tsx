import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { LiveProvider } from '../../system/live/live-provider.tsx';
import { buildLiveStreams } from '../../system/test-utils/build-live-streams.ts';
import { buildMockWireEvent } from '../../system/test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { EndedRunsPage } from './ended-runs-page.tsx';
import { tasksModule } from './tasks-module.tsx';
import { buildMockRun } from './test-utils/build-mock-run.ts';

test('it lists the runs that ended, each with a link to its own thread, and the times that were skipped', async () => {
  const stub = buildStubNixie({
    'tasks.runs': {
      runs: [buildMockRun()],
      passed: [
        {
          taskID: 'task-1',
          name: 'Water the ferns',
          dueAtMs: 1_799_000_000_000,
          cameAtMs: null,
          missed: 0,
          reason: 'too-late',
        },
      ],
      cursor: null,
    },
  });

  const rendered = renderWithRouter(<EndedRunsPage />, { nixie: stub.nixie });

  await rendered.findByText('All watered.');

  const runs = rendered.getByRole('list', { name: 'Past runs' });

  expect({
    listed: runs.childElementCount,
    href: runs.querySelector('a')?.getAttribute('href'),
    passed: rendered.getByRole('region', { name: 'Late and skipped times' }).textContent,
    covers:
      rendered.queryByText('The late and skipped times are those of the last 7 days.') !== null,
  }).toStrictEqual({
    listed: 1,
    href: '/tasks/task-1?thread=tasks%2Ftask-1%2Fstart-1',
    passed: expect.stringContaining('skipped, because it was too late to start'),
    covers: true,
  });
});

test('it shows what each run used, with no amount for a run whose price nixie does not know', async () => {
  const stub = buildStubNixie({
    'tasks.runs': {
      runs: [
        buildMockRun({ runID: 'run-1', turns: 2, dollars: 0.12, unpriced: 0 }),
        buildMockRun({ runID: 'run-2', turns: 3, dollars: 0.12, unpriced: 1 }),
        buildMockRun({ runID: 'run-3', turns: 1, dollars: null, unpriced: 1 }),
      ],
      passed: [],
      cursor: null,
    },
  });

  const rendered = renderWithRouter(<EndedRunsPage />, { nixie: stub.nixie });

  await rendered.findAllByText('All watered.');

  const items = rendered.getAllByRole('listitem');

  expect(items.map((item) => item.firstElementChild?.textContent)).toStrictEqual([
    'Water the ferns · done · 2 turns · $0.12',
    'Water the ferns · done · 3 turns · at least $0.12',
    'Water the ferns · done · 1 turn · cost unknown',
  ]);
});

test('it says when no run has ended, and that no time was late or skipped in 7 days', async () => {
  const stub = buildStubNixie({ 'tasks.runs': { runs: [], passed: [], cursor: null } });
  const rendered = renderWithRouter(<EndedRunsPage />, { nixie: stub.nixie });

  await rendered.findByText('No task run has ended.');

  expect(
    rendered.getByText('No time came late or was skipped in the last 7 days.'),
  ).toBeInTheDocument();
});

test('it adds the earlier runs below when you ask for them', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'tasks.runs': { runs: [buildMockRun()], passed: [], cursor: 'older' },
  });

  const rendered = renderWithRouter(<EndedRunsPage />, { nixie: stub.nixie });

  const earlier = await rendered.findByRole('button', { name: 'Show earlier runs' });

  stub.updateValue('tasks.runs', {
    runs: [buildMockRun({ runID: 'run-0', report: 'Watered long ago.' })],
    passed: [],
    cursor: null,
  });

  await user.click(earlier);
  await rendered.findByText('Watered long ago.');

  expect({
    listed: rendered.getByRole('list', { name: 'Past runs' }).childElementCount,
    asked: stub.calls.at(-1)?.input,
    more: rendered.queryByRole('button', { name: 'Show earlier runs' }),
  }).toStrictEqual({ listed: 2, asked: { cursor: 'older' }, more: null });
});

test('it says why a run failed', async () => {
  const stub = buildStubNixie({
    'tasks.runs': {
      runs: [buildMockRun({ outcome: 'failed', failure: 'The hose burst.', report: null })],
      passed: [],
      cursor: null,
    },
  });

  const rendered = renderWithRouter(<EndedRunsPage />, { nixie: stub.nixie });

  await rendered.findByText('The hose burst.');

  expect(rendered.getByRole('list', { name: 'Past runs' })).toHaveTextContent(
    /^Water the ferns · failed · .*The hose burst\.$/u,
  );
});

test('it shows the whole of a long report once you ask for it', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'tasks.runs': {
      runs: [buildMockRun({ report: 'Watered 9 ferns,', isReportCut: true })],
      passed: [],
      cursor: null,
    },
  });

  const rendered = renderWithRouter(<EndedRunsPage />, { nixie: stub.nixie });

  const more = await rendered.findByRole('button', { name: 'Show the whole report' });

  stub.updateValue('tasks.runs', {
    runs: [buildMockRun({ report: 'Watered 9 ferns, and 2 need a new pot.' })],
    passed: [],
    cursor: null,
  });

  await user.click(more);

  await expect(
    rendered.findByText('Watered 9 ferns, and 2 need a new pot.'),
  ).resolves.toBeInTheDocument();

  expect(stub.calls.at(-1)?.input).toStrictEqual({ runID: 'run-1' });
});

test('it keeps the start of a long report, and says so, when the rest does not load', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'tasks.runs': {
      runs: [buildMockRun({ report: 'Watered 9 ferns,', isReportCut: true })],
      passed: [],
      cursor: null,
    },
  });

  const rendered = renderWithRouter(<EndedRunsPage />, { nixie: stub.nixie });

  const more = await rendered.findByRole('button', { name: 'Show the whole report' });

  stub.updateResult('tasks.runs', { kind: 'stopped', hasBegun: false });

  await user.click(more);

  await expect(rendered.findByRole('alert')).resolves.toHaveTextContent(
    'The whole report did not load.',
  );

  expect(rendered.getByText('Watered 9 ferns,')).toBeInTheDocument();
});

test('it loads the runs again after a failure', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({});
  const rendered = renderWithRouter(<EndedRunsPage />, { nixie: stub.nixie });

  const again = await rendered.findByRole('button', { name: 'Load it again' });

  stub.updateValue('tasks.runs', { runs: [buildMockRun()], passed: [], cursor: null });

  await user.click(again);
  await rendered.findByText('All watered.');

  expect(rendered.queryByRole('alert')).toBeNull();
});

test('it shows a time that tasks skip while the page is open', async () => {
  const stub = buildStubNixie({ 'tasks.runs': { runs: [], passed: [], cursor: null } });
  const streams = buildLiveStreams();

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <EndedRunsPage />
    </LiveProvider>,
    {
      modules: [tasksModule],
      nixie: {
        ...stub.nixie,
        client: { ...stub.nixie.client, follow: streams.clientFollow },
      },
    },
  );

  await rendered.findByText('No task run has ended.');

  await waitFor(() => {
    expect(streams.opened).toHaveLength(1);
  });

  stub.updateValue('tasks.runs', {
    runs: [],
    passed: [
      {
        taskID: 'task-1',
        name: 'Water the ferns',
        dueAtMs: 1_799_000_000_000,
        cameAtMs: null,
        missed: 0,
        reason: 'held',
      },
    ],
    cursor: null,
  });

  streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({ eventKind: 'tasks.skipped' }),
  });

  await expect(
    rendered.findByRole('region', { name: 'Late and skipped times' }),
  ).resolves.toBeInTheDocument();
});
