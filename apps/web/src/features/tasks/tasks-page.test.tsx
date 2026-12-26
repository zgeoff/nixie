import { expect, test } from 'bun:test';
import { act, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { CatchUpContext } from '../../system/live/catch-up-context.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderLivePages } from '../../system/test-utils/render-live-pages.tsx';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { tasksModule } from './tasks-module.tsx';
import { TasksPage } from './tasks-page.tsx';
import { buildMockTask } from './test-utils/build-mock-task.ts';
import { buildMockTurn } from './test-utils/build-mock-turn.ts';
import type { Task } from './types.ts';

function setupTest(tasks: readonly Task[]) {
  const stub = buildStubNixie({
    'tasks.list': { otherWork: [], tasks },
    'tasks.read-wake-limit': { times: 20, isDamaged: false },
    'tasks.set-wake-limit': null,
    'agent.interrupt': { kind: 'interrupted' },
    'kernel.resume': null,
    'kernel.activity': {
      records: [],
      nextAfterSeq: 0,
      nextBeforeSeq: null,
      hasMore: false,
      isStoppedEarly: false,
    },
  });

  return { stub, user: userEvent.setup() };
}

test.each([
  ['at work', [buildMockTurn({ endedAtMs: null, outcome: null })]],
  ['waiting', [buildMockTurn()]],
] as const)('it shows the conversation %s above the tasks', async (state, turns) => {
  const ctx = setupTest([]);

  ctx.stub.updateValue('agent.turns', turns);
  ctx.stub.updateValue('kernel.status', { holds: [], failing: [], leftOut: [], refusedPlaces: [] });

  const rendered = renderWithRouter(<TasksPage onState={() => {}} state={undefined} />, {
    nixie: ctx.stub.nixie,
  });

  const row = await rendered.findByRole('listitem', { name: 'The conversation' });

  await waitFor(() => {
    expect(row).toHaveTextContent(state);
  });

  expect(within(row).getByRole('link')).toHaveAttribute('href', '/');
});

test('it shows the conversation paused when its own thread is held', async () => {
  const ctx = setupTest([]);

  ctx.stub.updateValue('agent.turns', []);

  ctx.stub.updateValue('kernel.status', {
    holds: [
      {
        subject: { type: 'threads.thread', id: 'conversation' },
        reason: 'kernel.paused',
        sinceMs: 1000,
      },
    ],
    failing: [],
    leftOut: [],
    refusedPlaces: [],
  });

  const rendered = renderWithRouter(<TasksPage onState={() => {}} state={undefined} />, {
    nixie: ctx.stub.nixie,
  });

  const row = await rendered.findByRole('listitem', { name: 'The conversation' });

  await waitFor(() => {
    expect(row).toHaveTextContent('paused');
  });
});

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
        threadID: 'tasks/task-1/run-1',
        startedBy: { on: 'time.repeats', dueAtMs: 1_799_999_000_000, isLate: true },
        used: { turns: 3, dollars: 0.25, unpriced: 0 },
      },
    }),
  ]);

  const rendered = renderWithRouter(<TasksPage onState={() => {}} state={undefined} />, {
    nixie: ctx.stub.nixie,
  });

  const row = await rendered.findByRole('listitem', { name: 'Water the ferns' });

  expect(row).toHaveTextContent(
    /waiting · last active .* · 2 actions under way.*Started by Garden round.*Starts: every day at 09:00 · next at .*late: it was due .* · 3 turns · \$0\.25.*Waits for an answer from Tide tables.*Waits for you to answer: Dig a bed.*Harbour log waits for its answer.*shed\.paint has gone\./u,
  );
});

test.each([
  ['the date of its next start on a task that waits', 'waiting', / · next at \w+ \d+, 2027, /u],
  ['no next start on a task you paused, which skips it', 'paused', /quiet for a while\.$/u],
] as const)('it shows %s', async (_name, state, words) => {
  const ctx = setupTest([
    buildMockTask({
      state,
      startsOn: 'conversation.quiet',
      startsWhen: 'The conversation has been quiet for a while.',
      nextAtMs: 1_800_000_060_000,
    }),
  ]);

  const rendered = renderWithRouter(<TasksPage onState={() => {}} state={undefined} />, {
    nixie: ctx.stub.nixie,
  });

  const starts = await rendered.findByText(/^Starts:/u);

  expect(starts.textContent).toMatch(words);
});

test('it shows only the tasks in the state that is picked, and marks its button', async () => {
  const ctx = setupTest([
    buildMockTask({ taskID: 'task-1', name: 'Water the ferns', state: 'waiting' }),
    buildMockTask({ taskID: 'task-2', name: 'Turn the compost', state: 'running' }),
  ]);

  const rendered = renderWithRouter(<TasksPage onState={() => {}} state="running" />, {
    nixie: ctx.stub.nixie,
  });

  await rendered.findByRole('listitem', { name: 'Turn the compost' });

  expect({
    waiting: rendered.queryByRole('listitem', { name: 'Water the ferns' }),
    pressed: rendered.getAllByRole('button', { pressed: true }).map((button) => button.textContent),
  }).toStrictEqual({ waiting: null, pressed: ['At work'] });
});

test.each([
  { title: 'no task is open', tasks: [], text: 'No task is open.' },
  {
    title: 'no open task is in the state',
    tasks: [buildMockTask({ state: 'waiting' })],
    text: 'No open task is in this state.',
  },
])('it says that $title', async (row) => {
  const ctx = setupTest(row.tasks);

  const rendered = renderWithRouter(<TasksPage onState={() => {}} state="paused" />, {
    nixie: ctx.stub.nixie,
  });

  await expect(rendered.findByText(row.text)).resolves.toBeInTheDocument();
});

test('it lists the tasks once you load a failed list again', async () => {
  const ctx = setupTest([buildMockTask()]);

  ctx.stub.updateResult('tasks.list', { kind: 'stopped', hasBegun: false });

  const rendered = renderWithRouter(<TasksPage onState={() => {}} state={undefined} />, {
    nixie: ctx.stub.nixie,
  });

  const alert = await rendered.findByText(/^The list of tasks did not load\./u);

  const failed = {
    empty: rendered.queryByText('No task is open.'),
    text: alert.textContent,
  };

  ctx.stub.updateValue('tasks.list', { otherWork: [], tasks: [buildMockTask()] });

  await ctx.user.click(within(alert).getByRole('button', { name: 'Load it again' }));
  await rendered.findByRole('listitem', { name: 'Water the ferns' });

  expect({ failed, after: rendered.queryByRole('alert') }).toStrictEqual({
    failed: {
      empty: null,
      text: 'The list of tasks did not load. nixie is stopping or has not started. Try again in a moment. Load it again',
    },
    after: null,
  });
});

test('it interrupts the turn of a task at work, from its row', async () => {
  const ctx = setupTest([
    buildMockTask({
      state: 'running',
      run: {
        runID: 'run-1',
        openedAtMs: 1_800_000_000_000,
        threadID: 'tasks/task-1/start-1',
        startedBy: null,
        used: { turns: 1, dollars: 0.25, unpriced: 0 },
      },
    }),
  ]);

  const rendered = renderWithRouter(<TasksPage onState={() => {}} state={undefined} />, {
    nixie: ctx.stub.nixie,
  });

  const interrupt = await rendered.findByRole('button', { name: 'Interrupt' });

  await ctx.user.click(interrupt);

  await waitFor(() => {
    expect(ctx.stub.calls).toContainEqual(
      expect.objectContaining({
        operation: 'agent.interrupt',
        input: { threadID: 'tasks/task-1/start-1' },
      }),
    );
  });
});

test('it says that nixie paused a task, and resumes that task alone', async () => {
  const ctx = setupTest([buildMockTask({ isPausedByNixie: true })]);

  ctx.stub.updateValue('kernel.status', {
    holds: [
      {
        subject: { type: 'kernel.everything', id: 'everything' },
        reason: 'you paused it',
        sinceMs: 1_800_000_000_000,
      },
    ],
    failing: [],
    leftOut: [],
    refusedPlaces: [],
  });

  const rendered = renderWithRouter(<TasksPage onState={() => {}} state={undefined} />, {
    nixie: ctx.stub.nixie,
  });

  const row = await rendered.findByRole('listitem', { name: 'Water the ferns' });

  const words = row.textContent;

  const resume = await within(row).findByRole('button', { name: 'Resume' });

  await ctx.user.click(resume);

  await waitFor(() => {
    expect(ctx.stub.calls).toContainEqual(
      expect.objectContaining({
        operation: 'kernel.resume',
        input: { only: { type: 'tasks.task', id: 'task-1' } },
      }),
    );
  });

  expect(words).toContain('paused by nixie');
});

test('it offers no resume of one task while a restore holds all of nixie', async () => {
  const ctx = setupTest([buildMockTask({ isPausedByNixie: true })]);
  const gate = ctx.stub.hold('kernel.status');

  ctx.stub.updateValue('kernel.status', {
    holds: [
      {
        subject: { type: 'kernel.everything', id: 'everything' },
        reason: 'kernel.restored',
        sinceMs: 1_800_000_000_000,
      },
    ],
    failing: [],
    leftOut: [],
    refusedPlaces: [],
  });

  const rendered = renderWithRouter(<TasksPage onState={() => {}} state={undefined} />, {
    nixie: ctx.stub.nixie,
  });

  const row = await rendered.findByRole('listitem', { name: 'Water the ferns' });

  await act(async () => {
    gate.resolve();

    await new Promise((resolve) => {
      setImmediate(resolve);
    });
  });

  const conversation = rendered.getByRole('listitem', { name: 'The conversation' });

  await waitFor(() => {
    expect(conversation).toHaveTextContent('paused by nixie');
  });

  expect(
    within(row)
      .getAllByRole('button')
      .map((button) => button.textContent),
  ).toStrictEqual(['Pause', 'Stop']);
});

test('it says that the cost of a run is unknown when nixie knows the price of no request', async () => {
  const ctx = setupTest([
    buildMockTask({
      state: 'running',
      run: {
        runID: 'run-1',
        openedAtMs: 1_800_000_000_000,
        threadID: 'tasks/task-1/run-1',
        startedBy: null,
        used: { turns: 3, dollars: null, unpriced: 3 },
      },
    }),
  ]);

  const rendered = renderWithRouter(<TasksPage onState={() => {}} state={undefined} />, {
    nixie: ctx.stub.nixie,
  });

  const row = await rendered.findByRole('listitem', { name: 'Water the ferns' });

  expect(row).toHaveTextContent(/This run opened [^$]* · 3 turns · cost unknown/u);
});

test('it saves how many times in a row tasks may wake each other, then shows the new number', async () => {
  const ctx = setupTest([]);

  const rendered = renderWithRouter(<TasksPage onState={() => {}} state={undefined} />, {
    nixie: ctx.stub.nixie,
  });

  const times = await rendered.findByRole('textbox', {
    name: 'Times in a row they may wake each other',
  });

  const before = times.getAttribute('value');

  await ctx.user.clear(times);
  await ctx.user.type(times, '35');

  ctx.stub.updateValue('tasks.read-wake-limit', { times: 35, isDamaged: false });

  await ctx.user.click(rendered.getByRole('button', { name: 'Save' }));
  await rendered.findByText('Saved.');

  expect({
    before,
    after: times.getAttribute('value'),
    sent: ctx.stub.calls
      .filter((call) => call.operation === 'tasks.set-wake-limit')
      .map((call) => call.input),
  }).toStrictEqual({ before: '20', after: '35', sent: [{ times: 35 }] });
});

test.each(['0', '1001', '2.5', 'many'])(
  'it does not send %s as the times in a row, and says what to write',
  async (text) => {
    const ctx = setupTest([]);

    const rendered = renderWithRouter(<TasksPage onState={() => {}} state={undefined} />, {
      nixie: ctx.stub.nixie,
    });

    const times = await rendered.findByRole('textbox', {
      name: 'Times in a row they may wake each other',
    });

    await ctx.user.clear(times);
    await ctx.user.type(times, `${text}{Enter}`);

    expect({
      button: rendered.getByRole('button', { name: 'Save' }).hasAttribute('disabled'),
      hint: rendered.getByRole('status').textContent,
      sent: ctx.stub.calls.filter((call) => call.operation === 'tasks.set-wake-limit'),
    }).toStrictEqual({ button: true, hint: 'Write a whole number from 1 to 1000.', sent: [] });
  },
);

test('it keeps the number you wrote, and says so, when the setting does not change', async () => {
  const ctx = setupTest([]);

  ctx.stub.updateResult('tasks.set-wake-limit', {
    kind: 'unreachable',
    operation: 'tasks.set-wake-limit',
  });

  const rendered = renderWithRouter(<TasksPage onState={() => {}} state={undefined} />, {
    nixie: ctx.stub.nixie,
  });

  const times = await rendered.findByRole('textbox', {
    name: 'Times in a row they may wake each other',
  });

  await ctx.user.clear(times);
  await ctx.user.type(times, '35');
  await ctx.user.click(rendered.getByRole('button', { name: 'Save' }));

  await expect(rendered.findByRole('alert')).resolves.toHaveTextContent(
    /^The setting did not change\./u,
  );

  expect(times).toHaveValue('35');
});

test('it says that it uses 20 when it cannot read the number you set, and saves 20 again', async () => {
  const ctx = setupTest([]);

  ctx.stub.updateValue('tasks.read-wake-limit', { times: 20, isDamaged: true });

  const rendered = renderWithRouter(<TasksPage onState={() => {}} state={undefined} />, {
    nixie: ctx.stub.nixie,
  });

  const damaged = await rendered.findByText(
    "nixie can't read the number you set, so it uses 20 until you set it again.",
  );

  ctx.stub.updateValue('tasks.read-wake-limit', { times: 20, isDamaged: false });

  await ctx.user.click(rendered.getByRole('button', { name: 'Save' }));
  await rendered.findByText('Saved.');

  expect(damaged).not.toBeInTheDocument();

  expect(ctx.stub.calls).toContainEqual(
    expect.objectContaining({ operation: 'tasks.set-wake-limit', input: { times: 20 } }),
  );
});

test('it offers no pause that you can press while the page catches up', async () => {
  const ctx = setupTest([buildMockTask()]);

  const rendered = renderWithRouter(
    <CatchUpContext value={{ late: ['tasks.list'], addWait: () => () => {}, isWaiting: true }}>
      <TasksPage onState={() => {}} state={undefined} />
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
            standing: 'open',
            state: 'at work',
            waitsForYou: false,
            lastEventAtMs: 1_800_000_000_000,
            href: '/visits/v-1',
          },
          {
            subject: { type: 'visits.visit', id: 'v-2' },
            name: 'Count the pots',
            how: 'joined',
            standing: 'let-go',
            state: null,
            waitsForYou: false,
            lastEventAtMs: null,
            href: '/visits/v-2',
          },
          {
            subject: { type: 'visits.visit', id: 'v-3' },
            name: 'Prune the vines',
            how: 'joined',
            standing: 'open',
            state: null,
            waitsForYou: true,
            lastEventAtMs: null,
            href: '/visits/v-3',
          },
          {
            subject: { type: 'visits.visit', id: 'v-4' },
            name: 'Water the beds',
            how: 'started',
            standing: 'open',
            state: 'Starting',
            waitsForYou: false,
            lastEventAtMs: null,
            href: '/visits/v-4',
          },
        ],
      },
      { label: 'Orchard visits', rows: [] },
    ],
  });

  const rendered = renderWithRouter(<TasksPage onState={() => {}} state={undefined} />, {
    nixie: ctx.stub.nixie,
  });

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
      'Prune the vineswaits for you · runs outside nixie, which follows it and did not start it · no event yet',
      expect.stringMatching(
        /^Check the ventsat work · outside nixie · requested by nixie · last event /u,
      ),
      'Count the potslet go, and may still run outside nixie, which did not start it · no event yet',
      'Water the bedsStarting · outside nixie · requested by nixie · no event yet',
    ],
    href: '/visits/v-2',
    empty: null,
  });
});

test('it never shows the name of other work that was forgotten while you were on another page, even when the new read fails', async () => {
  const ctx = setupTest([]);

  ctx.stub.updateValue('tasks.runs', { runs: [], passed: [], cursor: null });

  ctx.stub.updateValue('tasks.list', {
    tasks: [],
    otherWork: [
      {
        label: 'Greenhouse visits',
        rows: [
          {
            subject: { type: 'visits.visit', id: 'v-1' },
            name: 'Check the vents',
            how: 'started',
            standing: 'open',
            state: null,
            waitsForYou: false,
            lastEventAtMs: null,
            href: '/visits/v-1',
          },
        ],
      },
    ],
  });

  const rendered = renderLivePages({ stub: ctx.stub, module: tasksModule, path: '/tasks' });

  await rendered.findByRole('listitem', { name: 'Check the vents' });
  await ctx.user.click(rendered.getByRole('link', { name: 'Past runs' }));
  await rendered.findByRole('heading', { name: 'Past runs' });

  ctx.stub.updateResult('tasks.list', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the store is full',
  });

  await rendered.readAgainAfterErase('tasks.runs');

  const gate = ctx.stub.hold('tasks.list');

  await ctx.user.click(rendered.getByRole('link', { name: 'Tasks' }));
  await rendered.findByRole('heading', { name: 'Tasks' });

  const whileReading = rendered.queryByRole('listitem', { name: 'Check the vents' });

  gate.resolve();

  await rendered.findByRole('alert');

  expect({
    whileReading,
    afterFailure: rendered.queryByRole('listitem', { name: 'Check the vents' }),
  }).toStrictEqual({ whileReading: null, afterFailure: null });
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
            standing: 'open',
            state: null,
            waitsForYou: false,
            lastEventAtMs: null,
            href: '/visits/v-1',
          },
        ],
      },
    ],
  });

  const rendered = renderWithRouter(<TasksPage onState={() => {}} state="paused" />, {
    nixie: ctx.stub.nixie,
  });

  await rendered.findByRole('listitem', { name: 'Water the ferns' });

  expect(rendered.queryByRole('region', { name: 'Greenhouse visits' })).toBeNull();
});
