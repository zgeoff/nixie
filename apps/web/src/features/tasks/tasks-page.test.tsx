import { expect, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { CatchUpContext } from '../../system/live/catch-up-context.ts';
import { LiveProvider } from '../../system/live/live-provider.tsx';
import { buildLiveStreams } from '../../system/test-utils/build-live-streams.ts';
import { buildMockWireEvent } from '../../system/test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../../system/test-utils/build-stub-timer.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { tasksModule } from './tasks-module.tsx';
import { TasksPage } from './tasks-page.tsx';
import { buildMockTask } from './test-utils/build-mock-task.ts';
import type { Task } from './types.ts';

function setupTest(tasks: readonly Task[]) {
  const stub = buildStubNixie({
    'tasks.list': { otherWork: [], tasks },
    'tasks.limits': {
      limits: { default: { turns: 40, dollars: null }, max: { turns: null, dollars: 9 } },
      version: 3,
      isDamaged: false,
    },
    'tasks.set-limits': {
      kind: 'applied',
      limits: { default: { turns: 4, dollars: null }, max: { turns: null, dollars: 9 } },
      version: 4,
    },
    'tasks.raise-limits': { kind: 'raised', limits: { turns: 8, dollars: null } },
  });

  return { stub, user: userEvent.setup() };
}

test('it says how a task stands, what starts it next and whom it waits for', async () => {
  const ctx = setupTest([
    buildMockTask({
      name: 'Water the ferns',
      startsOn: 'time.repeats',
      startsWhen: 'every day at 09:00',
      nextAtMs: 1_800_000_060_000,
      problem: 'shed.paint has gone.',
      openActions: 2,
      waitsFor: [
        { kind: 'answer', what: 'Tide tables', sinceMs: null },
        { kind: 'card', what: 'Dig a bed', sinceMs: null },
      ],
      waitedForBy: [{ taskID: 'task-2', name: 'Harbour log' }],
      startedBy: { taskID: 'task-3', name: 'Garden round' },
      run: {
        runID: 'run-1',
        openedAtMs: 1_800_000_000_000,
        startedBy: { on: 'time.repeats', dueAtMs: 1_799_999_000_000, isLate: true },
        limits: { turns: 8, dollars: null },
        used: { turns: 3, dollars: 0.25 },
      },
    }),
  ]);

  const rendered = renderWithRouter(<TasksPage />, { nixie: ctx.stub.nixie });

  const row = await rendered.findByRole('listitem', { name: 'Water the ferns' });

  expect(row).toHaveTextContent(
    /waiting · last active .* · 2 actions under way.*Started by Garden round.*Starts: every day at 09:00 · next at .*late: it was due .* · 3 of 8 turns · \$0\.25.*Waits for an answer from Tide tables.*Waits for you to answer: Dig a bed.*Harbour log waits for its answer.*shed\.paint has gone\./u,
  );
});

test('it shows only the tasks in the state you pick, until you clear it', async () => {
  const ctx = setupTest([
    buildMockTask({ taskID: 'task-1', name: 'Water the ferns', state: 'waiting' }),
    buildMockTask({ taskID: 'task-2', name: 'Turn the compost', state: 'running' }),
  ]);

  const rendered = renderWithRouter(<TasksPage />, { nixie: ctx.stub.nixie });

  await rendered.findByRole('listitem', { name: 'Water the ferns' });
  await ctx.user.click(rendered.getByRole('button', { name: 'At work' }));

  const picked = rendered.queryByRole('listitem', { name: 'Water the ferns' });

  await ctx.user.click(rendered.getByRole('button', { name: 'All' }));

  expect({
    picked,
    cleared: rendered.getByRole('listitem', { name: 'Water the ferns' }).tagName,
  }).toStrictEqual({ picked: null, cleared: 'LI' });
});

test('it raises only the limit you wrote, for a run that is held at one', async () => {
  const ctx = setupTest([
    buildMockTask({
      state: 'limited',
      run: {
        runID: 'run-1',
        openedAtMs: 1_800_000_000_000,
        startedBy: null,
        limits: { turns: 3, dollars: 2 },
        used: { turns: 3, dollars: 0.5 },
      },
    }),
  ]);

  const rendered = renderWithRouter(<TasksPage />, { nixie: ctx.stub.nixie });

  const form = await rendered.findByRole('form', { name: 'Raise its limit' });

  await ctx.user.type(within(form).getByRole('textbox', { name: 'New limit of turns' }), '8');
  await ctx.user.click(within(form).getByRole('button', { name: 'Raise and go on' }));

  expect(ctx.stub.calls).toContainEqual(
    expect.objectContaining({
      operation: 'tasks.raise-limits',
      input: { taskID: 'task-1', turns: 8 },
    }),
  );
});

test('it saves the limits of every task, with an empty field as no limit', async () => {
  const ctx = setupTest([]);
  const rendered = renderWithRouter(<TasksPage />, { nixie: ctx.stub.nixie });

  const turns = await rendered.findByRole('textbox', { name: 'Turns for each run' });

  await ctx.user.clear(turns);
  await ctx.user.type(turns, '4');
  await ctx.user.click(rendered.getByRole('button', { name: 'Save the limits' }));

  expect(ctx.stub.calls).toContainEqual(
    expect.objectContaining({
      operation: 'tasks.set-limits',
      input: {
        default: { turns: 4, dollars: null },
        max: { turns: null, dollars: 9 },
        base: 3,
      },
    }),
  );
});

test('it offers no pause that you can press while the page catches up', async () => {
  const ctx = setupTest([buildMockTask()]);

  const rendered = renderWithRouter(
    <CatchUpContext value={{ late: ['tasks.list'], addWait: () => () => {}, isWaiting: true }}>
      <TasksPage />
    </CatchUpContext>,
    { nixie: ctx.stub.nixie },
  );

  await expect(rendered.findByRole('button', { name: 'Pause' })).resolves.toBeDisabled();
});

test('it reads the tasks once for a burst of events, so none of them drops the read before it', async () => {
  const ctx = setupTest([buildMockTask()]);
  const streams = buildLiveStreams();
  const timer = buildStubTimer();

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <TasksPage />
    </LiveProvider>,
    {
      modules: [tasksModule],
      nixie: {
        ...ctx.stub.nixie,
        client: { ...ctx.stub.nixie.client, follow: streams.clientFollow },
        startTimer: timer.startTimer,
      },
    },
  );

  await rendered.findByRole('listitem', { name: 'Water the ferns' });

  const countReads = () => ctx.stub.calls.filter((call) => call.operation === 'tasks.list').length;
  const before = countReads();
  const pending = timer.countPending();

  for (const seq of [1, 2, 3]) {
    streams.opened[0]?.push({
      kind: 'event',
      event: buildMockWireEvent({ seq, eventKind: 'agent.message' }),
    });
  }

  await waitFor(() => {
    expect(timer.countPending()).toBeGreaterThan(pending);
  });

  const during = countReads();

  timer.advance(1000);

  await waitFor(() => {
    expect(countReads()).toBe(before + 1);
  });

  expect(during).toBe(before);
});
