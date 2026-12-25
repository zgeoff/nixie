import { expect, onTestFinished, spyOn, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import invariant from 'tiny-invariant';
import { LiveProvider } from '../../system/live/live-provider.tsx';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderLivePages } from '../../system/test-utils/render-live-pages.tsx';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { UnsentProvider } from '../../system/unsent/unsent-provider.tsx';
import { pickField } from '../../system/utils/pick-field.ts';
import { TaskPage } from './task-page.tsx';
import { tasksModule } from './tasks-module.tsx';
import { buildMockAction } from './test-utils/build-mock-action.ts';
import { buildMockRun } from './test-utils/build-mock-run.ts';
import { buildMockTask } from './test-utils/build-mock-task.ts';
import { buildMockTurn } from './test-utils/build-mock-turn.ts';
import { buildMockWholeTask } from './test-utils/build-mock-whole-task.ts';
import type { WholeTask } from './types.ts';

function setupTest(task: WholeTask) {
  const stub = buildStubNixie({
    'tasks.read': task,
    'tasks.list': {
      otherWork: [],
      tasks: [buildMockTask({ taskID: 'task-9', name: 'Moss watch' })],
    },
    'tasks.runs': { runs: [], passed: [], cursor: null },
    'kernel.actors': [],
    'kernel.pause': null,
    'threads.read': {
      entries: [
        {
          messageID: 'm-2',
          who: 'assistant',
          sentBy: { thread: 'tasks/task-1/run-1' },
          atMs: 200,
          text: 'Misted.',
          isCut: false,
        },
        {
          messageID: 'm-1',
          who: 'others',
          sentBy: { thread: 'tasks/task-9' },
          atMs: 100,
          text: 'Is the moss dry?',
          isCut: false,
        },
      ],
      next: null,
    },
    'agent.turns': [
      buildMockTurn({
        endedAtMs: 200,
        tools: [{ name: 'shed_mist', outcome: 'done', actionID: 'a-1' }],
      }),
    ],
    'tasks.change': {
      kind: 'changed',
      firstAtMs: null,
      rules: {
        changes: ['Let it use shed_dig'],
        mayStillAsk: [],
        refused: [],
        refusedPlaces: [],
        elsewhere: '',
      },
    },
    'tasks.post': {
      kind: 'sent',
      messageID: 'm-3',
      woke: false,
      note: 'It reads this when it starts next.',
    },
  });

  return {
    stub,
    user: userEvent.setup(),
    render: (threadID: string | null = null) =>
      renderWithRouter(
        <LiveProvider onRefused={() => {}}>
          <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
            <TaskPage taskID="task-1" threadID={threadID} />
          </UnsentProvider>
        </LiveProvider>,
        {
          nixie: stub.nixie,
          modules: [
            tasksModule,
            { name: 'shed', AfterForget: () => <p>The shed keeps a copy for a week.</p> },
          ],
        },
      ),
  };
}

test('it shows what the task read and said, with who said it by name and what each turn used', async () => {
  const ctx = setupTest(buildMockWholeTask());
  const rendered = ctx.render();

  const messages = await rendered.findByRole('list', { name: 'Messages' });

  await within(messages).findByText('Used 1 tool');

  const sender = await within(messages).findByRole('link', { name: 'Moss watch' });

  expect({
    text: messages.textContent,
    sender: sender.getAttribute('href'),
    read: ctx.stub.calls.find((call) => call.operation === 'threads.read')?.input,
  }).toStrictEqual({
    text: 'Moss watchIs the moss dry?The taskMisted.Used 1 toolshed_mist — done',
    sender: '/tasks/task-9?thread=tasks%2Ftask-9#at-100',

    // Left out, include would leave out what other tasks said.
    read: expect.objectContaining({ include: ['user', 'assistant', 'others'] }),
  });
});

test('it says that a pause is requested while a request to the model is out', async () => {
  const ctx = setupTest(buildMockWholeTask({ state: 'paused', isAsking: true }));
  const rendered = ctx.render();

  await expect(rendered.findByText(/^pause requested/u)).resolves.toBeInTheDocument();
});

test.each([
  ['attempting', /^pause requested .*actions: 0 queued, 1 begun/u],
  ['queued', /^paused .*actions: 1 queued, 0 begun/u],
] as const)('it says how a pause stands while an action is %s', async (state, text) => {
  const ctx = setupTest(buildMockWholeTask({ state: 'paused', openActions: 1 }));

  ctx.stub.updateValue('kernel.activity', {
    records: [buildMockAction({ id: 'a-1', result: 'sending', sentence: 'Order seeds', state })],
    nextAfterSeq: 0,
    nextBeforeSeq: null,
    hasMore: false,
    isStoppedEarly: false,
  });

  const rendered = ctx.render();

  await expect(rendered.findByText(text)).resolves.toBeInTheDocument();
});

test.each([
  { state: 'running', shown: true },
  { state: 'paused', shown: false },
] as const)('it shows an open turn at work in a task that is $state: $shown', async (row) => {
  const ctx = setupTest(buildMockWholeTask({ state: row.state }));

  ctx.stub.updateValue('agent.turns', [
    buildMockTurn({
      endedAtMs: null,
      outcome: null,
      tools: [{ name: 'shed_mist', outcome: 'done', actionID: 'a-1' }],
    }),
  ]);

  const rendered = ctx.render();

  await rendered.findByText('Used 1 tool');

  expect(rendered.queryByText('At work…') !== null).toBe(row.shown);
});

test('it changes only what you edited, then leads to the card for the rules that the change needs', async () => {
  const ctx = setupTest(buildMockWholeTask({ startsWhen: 'every day at 09:00' }));
  const rendered = ctx.render();

  const change = await rendered.findByRole('button', { name: 'Change' });

  await ctx.user.click(change);

  const starts = rendered.queryByText('It starts: every day at 09:00') !== null;
  const brief = rendered.getByRole('textbox', { name: 'Brief' });

  await ctx.user.clear(brief);
  await ctx.user.type(brief, 'Mist the moss.');
  await ctx.user.click(rendered.getByRole('button', { name: 'Save the change' }));

  const link = await rendered.findByRole('link', { name: 'Answer in Approvals' });

  const changes = ctx.stub.calls.filter((call) => call.operation === 'tasks.change');

  expect({ starts, href: link.getAttribute('href'), changes }).toStrictEqual({
    starts: true,
    href: '/approvals',
    changes: [expect.objectContaining({ input: { taskID: 'task-1', brief: 'Mist the moss.' } })],
  });
});

test('it takes every word of a task forgotten elsewhere off the page, and keeps them away when a later read fails', async () => {
  const ctx = setupTest(buildMockWholeTask());

  const rendered = renderLivePages({
    stub: ctx.stub,
    module: tasksModule,
    path: '/tasks/task-1',
  });

  const change = await rendered.findByRole('button', { name: 'Change' });

  await ctx.user.click(change);

  ctx.stub.updateResult('tasks.read', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'not-found' },
  });

  await rendered.readAgainAfterErase('tasks.read');
  await rendered.findByText('No task has this ID. It may be forgotten.');

  ctx.stub.updateResult('tasks.read', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the store is full',
  });

  // the page has drawn the end of the first read by the time the second one starts
  await rendered.readAgainAfterErase('tasks.read');
  await rendered.readAgainAfterErase('tasks.read');

  expect(rendered.getByRole('main').textContent).toBe(
    'TasksNo task has this ID. It may be forgotten.',
  );
});

test('it keeps only what you typed, and saves nothing, when nixie no longer knows the task', async () => {
  const ctx = setupTest(buildMockWholeTask());

  const rendered = renderLivePages({
    stub: ctx.stub,
    module: tasksModule,
    path: '/tasks/task-1',
  });

  const change = await rendered.findByRole('button', { name: 'Change' });

  await ctx.user.click(change);
  await ctx.user.type(rendered.getByRole('textbox', { name: 'Brief' }), ' Twice.');

  ctx.stub.updateResult('tasks.read', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'not-found' },
  });

  await rendered.readAgainAfterErase('tasks.read');
  await rendered.findByText(/This task was forgotten while you wrote/u);

  expect({
    title: rendered.queryByRole('heading', { level: 1 }),
    brief: rendered.getByRole('textbox', { name: 'Brief' }),
    isSaveOff: rendered.getByRole('button', { name: 'Save the change' }).hasAttribute('disabled'),
  }).toStrictEqual({
    title: null,
    brief: expect.objectContaining({ value: 'Water each fern. Twice.' }),
    isSaveOff: true,
  });
});

test('it takes the change form away with a task forgotten elsewhere when you changed nothing in it', async () => {
  const ctx = setupTest(buildMockWholeTask());

  const rendered = renderLivePages({
    stub: ctx.stub,
    module: tasksModule,
    path: '/tasks/task-1',
  });

  const change = await rendered.findByRole('button', { name: 'Change' });

  await ctx.user.click(change);

  expect(rendered.getByRole('textbox', { name: 'Brief' })).toHaveValue('Water each fern.');

  ctx.stub.updateValue(
    'tasks.read',
    buildMockWholeTask({ name: null, brief: null, state: 'stopped' }),
  );

  await rendered.readAgainAfterErase('tasks.read');
  await rendered.findByRole('heading', { name: 'A forgotten task' });

  expect(rendered.queryByRole('form', { name: 'Change this task' })).toBeNull();
});

test('it keeps what you typed in the change form when the task is forgotten elsewhere', async () => {
  const ctx = setupTest(buildMockWholeTask());

  const rendered = renderLivePages({
    stub: ctx.stub,
    module: tasksModule,
    path: '/tasks/task-1',
  });

  const change = await rendered.findByRole('button', { name: 'Change' });

  await ctx.user.click(change);
  await ctx.user.type(rendered.getByRole('textbox', { name: 'Brief' }), ' Twice.');

  ctx.stub.updateValue(
    'tasks.read',
    buildMockWholeTask({ name: null, brief: null, state: 'stopped' }),
  );

  await rendered.readAgainAfterErase('tasks.read');
  await rendered.findByRole('heading', { name: 'A forgotten task' });

  expect(rendered.getByRole('textbox', { name: 'Brief' })).toHaveValue('Water each fern. Twice.');
});

test('it drops the whole text of a long message forgotten elsewhere when its next read fails', async () => {
  const ctx = setupTest(buildMockWholeTask());
  const entry = { messageID: 'm-2', who: 'assistant', atMs: 200 } as const;

  ctx.stub.updateValueByInput('threads.read', (input) => ({
    entries: [
      pickField(input, 'messageID') === undefined
        ? { ...entry, text: 'Misted the', isCut: true }
        : { ...entry, text: 'Misted the ferns by the door.', isCut: false },
    ],
    next: null,
  }));

  const rendered = renderLivePages({
    stub: ctx.stub,
    module: tasksModule,
    path: '/tasks/task-1',
  });

  await rendered.findByText('Misted the ferns by the door.');

  ctx.stub.updateValueByInput('threads.read', (input) => {
    invariant(pickField(input, 'messageID') === undefined, 'the read of the whole message fails');

    return { entries: [{ ...entry, text: null, isCut: false }], next: null };
  });

  await rendered.readAgainAfterErase('threads.read');
  await rendered.findByText('— forgotten');

  expect(rendered.queryByText('Misted the ferns by the door.')).toBeNull();
});

test('it lists the places that a rule refuses, with no card to answer', async () => {
  const ctx = setupTest(buildMockWholeTask());

  ctx.stub.updateValue('tasks.change', {
    kind: 'changed',
    firstAtMs: null,
    rules: {
      changes: [],
      mayStillAsk: [],
      refused: [],
      refusedPlaces: ['address kim@shop.example'],
      elsewhere: '',
    },
  });

  const rendered = ctx.render();

  const change = await rendered.findByRole('button', { name: 'Change' });

  await ctx.user.click(change);

  await ctx.user.type(
    rendered.getByRole('textbox', { name: /^Places/u }),
    'address kim@shop.example',
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Save the change' }));

  const offer = await rendered.findByRole('region', { name: 'Allow what the task does' });

  expect(offer.textContent).toBe('A rule refuses these places:address kim@shop.example');
});

test('it says what a forget takes with it before you confirm', async () => {
  const ctx = setupTest(buildMockWholeTask());
  const rendered = ctx.render();

  const forget = await rendered.findByRole('button', { name: 'Forget' });

  await ctx.user.click(forget);

  const asked = rendered.getByRole('group', { name: 'Forget this task' });

  await waitFor(() => {
    expect(within(asked).getByRole('button', { name: 'Forget for good' })).toBeEnabled();
  });

  expect(asked).toHaveTextContent(
    /It stops first, and nothing starts it again\..*Its brief, everything it read and said, and its reports go/u,
  );
});

test('it shows what each module says under a forget once the task is forgotten', async () => {
  const ctx = setupTest(buildMockWholeTask());

  ctx.stub.updateValue('tasks.forget', { kind: 'forgotten' });

  const rendered = ctx.render();

  const ask = await rendered.findByRole('button', { name: 'Forget' });

  await ctx.user.click(ask);

  const forget = rendered.getByRole('button', { name: 'Forget for good' });

  await waitFor(() => {
    expect(forget).toBeEnabled();
  });

  const early = rendered.queryByText('The shed keeps a copy for a week.');

  await ctx.user.click(forget);

  const line = await rendered.findByText('The shed keeps a copy for a week.');

  expect(early).toBeNull();
  expect(line).toBeInTheDocument();
  expect(rendered.getByRole('status')).toHaveTextContent('The task is forgotten.');
});

test('it posts what you write to the task, and says when the task reads it later', async () => {
  const ctx = setupTest(buildMockWholeTask());
  const rendered = ctx.render();

  const box = await rendered.findByRole('textbox', { name: 'Message to the task' });

  await ctx.user.type(box, 'Mist the moss first.');
  await ctx.user.click(rendered.getByRole('button', { name: 'Send' }));
  await rendered.findByText('It reads this when it starts next.');

  expect(ctx.stub.calls).toContainEqual(
    expect.objectContaining({
      operation: 'tasks.post',
      input: expect.objectContaining({ to: 'task-1', text: 'Mist the moss first.' }),
    }),
  );
});

test('it says that a task that ended takes no more messages', async () => {
  const ctx = setupTest(buildMockWholeTask({ state: 'stopped', endedAtMs: 1_800_000_000_000 }));
  const rendered = ctx.render();

  await rendered.findByText('This task has ended, so it takes no more messages.');

  expect(rendered.queryByRole('textbox', { name: 'Message to the task' })).toBeNull();
});

test('it lists what a resting task was sent, with who sent each', async () => {
  const ctx = setupTest(
    buildMockWholeTask({
      unread: [
        { messageID: 'kept-1', from: 'user', taskID: null, text: 'Skip the moss.', atMs: 100 },
        {
          messageID: 'kept-2',
          from: 'conversation',
          taskID: null,
          text: 'Bring a cloth.',
          atMs: 200,
        },
        { messageID: 'kept-3', from: 'task', taskID: 'task-9', text: null, atMs: 300 },
        { messageID: 'kept-4', from: 'task', taskID: 'task-8', text: 'Hello.', atMs: 400 },
      ],
    }),
  );

  const rendered = ctx.render();

  const unread = await rendered.findByRole('region', { name: 'Waiting for its next start' });

  await within(unread).findByText('Moss watch');

  const items = within(unread).getAllByRole('listitem');

  expect(items.map((item) => item.textContent)).toStrictEqual([
    expect.stringMatching(/^You .*Skip the moss\.$/u),
    expect.stringMatching(/^The conversation .*Bring a cloth\.$/u),
    expect.stringMatching(/^Moss watch .*— forgotten$/u),
    expect.stringMatching(/^Another task .*Hello\.$/u),
  ]);
});

test('it opens at the message that a link names by its time', async () => {
  const ctx = setupTest(buildMockWholeTask());
  const scroll = spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(() => {});

  onTestFinished(() => {
    scroll.mockRestore();
  });

  const rendered = ctx.render();

  await rendered.findByText('Is the moss dry?');
  await rendered.router.navigate({ to: '/', hash: 'at-150' });

  await waitFor(() => {
    expect(scroll).toHaveBeenCalledTimes(1);
  });

  const opened = rendered.getByText('Is the moss dry?').closest('li');

  expect(scroll.mock.contexts[0]).toBe(opened);
});

test('it loads earlier messages until it finds the one that a link names', async () => {
  const ctx = setupTest(buildMockWholeTask());
  const scroll = spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(() => {});

  onTestFinished(() => {
    scroll.mockRestore();
  });

  ctx.stub.updateValue('threads.read', {
    entries: [{ messageID: 'm-9', who: 'assistant', atMs: 900, text: 'Newest.', isCut: false }],
    next: 'older',
  });

  const rendered = ctx.render();

  await rendered.findByText('Newest.');

  ctx.stub.updateValue('threads.read', {
    entries: [{ messageID: 'm-1', who: 'user', atMs: 100, text: 'Mist them.', isCut: false }],
    next: null,
  });

  await rendered.router.navigate({ to: '/', hash: 'at-150' });

  await waitFor(() => {
    expect(scroll).toHaveBeenCalledTimes(1);
  });

  expect({
    opened: scroll.mock.contexts[0] === rendered.getByText('Mist them.').closest('li'),
    asked: ctx.stub.calls.findLast((call) => call.operation === 'threads.read')?.input,
  }).toStrictEqual({ opened: true, asked: expect.objectContaining({ after: 'older' }) });
});

test('it waits for its newest messages before it opens at the one a link names', async () => {
  const ctx = setupTest(buildMockWholeTask());
  const scroll = spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(() => {});

  onTestFinished(() => {
    scroll.mockRestore();
  });

  const rendered = ctx.render();

  await rendered.findByText('Misted.');
  await rendered.router.navigate({ to: '/$', params: { _splat: 'away' } });

  ctx.stub.updateValue('threads.read', {
    entries: [
      {
        messageID: 'm-3',
        who: 'assistant',
        sentBy: { thread: 'tasks/task-1/run-1' },
        atMs: 300,
        text: 'Misted again.',
        isCut: false,
      },
    ],
    next: null,
  });

  await rendered.router.navigate({ to: '/', hash: 'at-300' });

  await waitFor(() => {
    expect(scroll).toHaveBeenCalled();
  });

  const opened = scroll.mock.contexts.map((item) =>
    item instanceof HTMLElement ? item.textContent : null,
  );

  expect(opened).toStrictEqual(['The taskMisted again.']);
});

test('it shows the past start that a link names, with its thread and a way to the newest', async () => {
  const ctx = setupTest(buildMockWholeTask({ threadID: 'tasks/task-1/start-2' }));

  ctx.stub.updateValue('tasks.runs', { runs: [buildMockRun()], passed: [], cursor: null });

  const rendered = ctx.render('tasks/task-1/start-1');

  const start = await rendered.findByRole('region', { name: 'The start you are reading' });

  await within(start).findByText(/the start that opened/u);

  await rendered.findByText('Misted.');

  expect({
    newest: within(start).getByRole('link', { name: 'Go to the newest' }).getAttribute('href'),
    report: within(start).queryByText('All watered.') !== null,
    cleaned: within(start).queryByText(/cleaned up/u),
    threads: ctx.stub.calls
      .filter((call) => call.operation === 'threads.read')
      .map((call) => call.input),
  }).toStrictEqual({
    newest: '/tasks/task-1',
    report: true,
    cleaned: null,
    threads: [expect.objectContaining({ threadID: 'tasks/task-1/start-1' })],
  });
});

test('it gives the report of a past start whose steps were cleaned up', async () => {
  const ctx = setupTest(buildMockWholeTask({ threadID: 'tasks/task-1/start-2' }));

  ctx.stub.updateValue('tasks.runs', { runs: [buildMockRun()], passed: [], cursor: null });
  ctx.stub.updateValue('agent.turns', []);

  const rendered = ctx.render('tasks/task-1/start-1');

  const start = await rendered.findByRole('region', { name: 'The start you are reading' });

  await within(start).findByText(
    'Its steps were cleaned up after it ended. Its report is still here.',
  );

  expect(within(start).getByText('All watered.')).toBeInTheDocument();
});

test.each([
  ['tasks.read', 'The task did not load.'],
  ['tasks.runs', 'Its runs did not load.'],
  ['threads.read', 'Its messages did not load.'],
  ['agent.turns', 'What its turns did, did not load.'],
] as const)('it loads %s again after a failure', async (operation, sentence) => {
  const ctx = setupTest(buildMockWholeTask());
  const gate = ctx.stub.hold(operation);
  const rendered = ctx.render();

  await waitFor(() => {
    expect(ctx.stub.calls.map((call) => call.operation)).toContain(operation);
  });

  gate.reject(new TypeError('Failed to fetch'));

  const alert = await rendered.findByText(new RegExp(`^${sentence}`, 'u'));

  ctx.stub.release(operation);

  await ctx.user.click(within(alert).getByRole('button', { name: 'Load it again' }));

  await waitFor(() => {
    expect(rendered.queryByRole('alert')).toBeNull();
  });

  await expect(rendered.findByText('Used 1 tool')).resolves.toBeInTheDocument();
});
