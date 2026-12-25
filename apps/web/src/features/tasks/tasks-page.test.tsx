import { expect, test } from 'bun:test';
import { within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { CatchUpContext } from '../../system/live/catch-up-context.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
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

test('it shows the work beside the tasks after those at work, with what waits for you first', async () => {
  const ctx = setupTest([
    buildMockTask({ taskID: 'task-1', name: 'Water the ferns', state: 'waiting' }),
    buildMockTask({ taskID: 'task-2', name: 'Turn the compost', state: 'running' }),
  ]);

  ctx.stub.updateValue('tasks.list', {
    tasks: [
      buildMockTask({ taskID: 'task-1', name: 'Water the ferns', state: 'waiting' }),
      buildMockTask({ taskID: 'task-2', name: 'Turn the compost', state: 'running' }),
    ],
    otherWork: [
      {
        label: 'Greenhouse visits',
        rows: [
          {
            subject: { type: 'visits.visit', id: 'v-1' },
            name: 'Check the vents',
            how: 'started',
            state: 'at work',
            waitsForYou: false,
            lastEventAtMs: 1_800_000_000_000,
            href: '/visits/v-1',
          },
          {
            subject: { type: 'visits.visit', id: 'v-2' },
            name: 'Count the pots',
            how: 'joined',
            state: null,
            waitsForYou: true,
            lastEventAtMs: null,
            href: '/visits/v-2',
          },
        ],
      },
      { label: 'Orchard visits', rows: [] },
    ],
  });

  const rendered = renderWithRouter(<TasksPage />, { nixie: ctx.stub.nixie });

  const region = await rendered.findByRole('region', { name: 'Greenhouse visits' });

  const regions = rendered.getAllByRole('region').map((one) => one.getAttribute('aria-label'));

  expect({
    regions: regions.slice(0, 3),
    rows: within(region)
      .getAllByRole('listitem')
      .map((row) => row.textContent),
    href: within(region).getByRole('link', { name: 'Count the pots' }).getAttribute('href'),
    empty: rendered.queryByRole('region', { name: 'Orchard visits' }),
  }).toStrictEqual({
    regions: ['At work', 'Greenhouse visits', 'Waiting or held'],
    rows: [
      'Count the potswaits for you · runs outside nixie, which follows it and did not start it',
      expect.stringMatching(
        /^Check the ventsat work · runs outside nixie, which started it · last event /u,
      ),
    ],
    href: '/visits/v-2',
    empty: null,
  });
});

test('it leaves the other work out while you pick a state of tasks', async () => {
  const ctx = setupTest([]);

  ctx.stub.updateValue('tasks.list', {
    tasks: [buildMockTask({ state: 'paused' })],
    otherWork: [
      {
        label: 'Greenhouse visits',
        rows: [
          {
            subject: { type: 'visits.visit', id: 'v-1' },
            name: 'Check the vents',
            how: 'started',
            state: null,
            waitsForYou: false,
            lastEventAtMs: null,
            href: '/visits/v-1',
          },
        ],
      },
    ],
  });

  const rendered = renderWithRouter(<TasksPage />, { nixie: ctx.stub.nixie });

  await rendered.findByRole('region', { name: 'Greenhouse visits' });
  await ctx.user.click(rendered.getByRole('button', { name: 'Paused' }));

  expect({
    other: rendered.queryByRole('region', { name: 'Greenhouse visits' }),
    task: rendered.getByRole('listitem', { name: 'Water the ferns' }).tagName,
  }).toStrictEqual({ other: null, task: 'LI' });
});
