import { expect, onTestFinished, spyOn, test } from 'bun:test';
import { act, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { isRecord } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { burstQuietMs } from '../../system/live/create-burst-gatherer.ts';
import { LiveProvider } from '../../system/live/live-provider.tsx';
import { PopupThreadsProvider } from '../../system/questions/popup-threads-provider.tsx';
import { QuestionPopup } from '../../system/questions/question-popup.tsx';
import { buildLiveStreams } from '../../system/test-utils/build-live-streams.ts';
import { buildMockActionRecord } from '../../system/test-utils/build-mock-action-record.ts';
import { buildMockQuestion } from '../../system/test-utils/build-mock-question.ts';
import { buildMockWireEvent } from '../../system/test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../../system/test-utils/build-stub-timer.ts';
import { renderLivePages } from '../../system/test-utils/render-live-pages.tsx';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { UnsentProvider } from '../../system/unsent/unsent-provider.tsx';
import { pickField } from '../../system/utils/pick-field.ts';
import { TaskPage } from './task-page.tsx';
import { tasksModule } from './tasks-module.tsx';
import { buildMockAction } from './test-utils/build-mock-action.ts';
import { buildMockActivityPage } from './test-utils/build-mock-activity-page.ts';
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
    'kernel.activity': buildMockActivityPage([]),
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

  const streams = buildLiveStreams();

  return {
    stub,
    streams,
    user: userEvent.setup(),
    render: (threadID: string | null = null) =>
      renderWithRouter(
        <LiveProvider onRefused={() => {}}>
          <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
            <TaskPage taskID="task-1" threadID={threadID} />
          </UnsentProvider>
        </LiveProvider>,
        {
          nixie: {
            ...stub.nixie,
            client: { ...stub.nixie.client, follow: streams.clientFollow },
          },
          modules: [tasksModule],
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

test.each([
  ['the brief', { who: 'others', sentBy: { feature: 'tasks' } }],
  ['a message from another feature', { who: 'others', sentBy: { feature: 'mail' } }],
  ['your message', { who: 'user' }],
] as const)('it shows the words of %s as they came', async (_title, from) => {
  const ctx = setupTest(buildMockWholeTask());
  const text = 'Your code is 12*34*56.\nSign in at [bank.example](http://other.example/x).';

  ctx.stub.updateValue('threads.read', {
    entries: [{ messageID: 'm-1', ...from, atMs: 100, text, isCut: false }],
    next: null,
  });

  const rendered = ctx.render();

  const messages = await rendered.findByRole('list', { name: 'Messages' });
  const shown = await within(messages).findByText(/^Your code/u);

  expect(shown.textContent).toBe(text);
  expect(within(messages).queryByRole('link')).toBeNull();
});

test.each([
  ["the task's own reply", { who: 'assistant', sentBy: { thread: 'tasks/task-1/run-1' } }],
  ['a message from another task', { who: 'others', sentBy: { thread: 'tasks/task-9' } }],
] as const)('it formats %s', async (_title, from) => {
  const ctx = setupTest(buildMockWholeTask());

  ctx.stub.updateValue('threads.read', {
    entries: [{ messageID: 'm-1', ...from, atMs: 100, text: 'The moss is **dry**.', isCut: false }],
    next: null,
  });

  const rendered = ctx.render();

  const shown = await rendered.findByText('dry');

  expect(shown.tagName).toBe('STRONG');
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
  { title: 'at work', task: { state: 'running' }, shown: true },
  { title: 'paused', task: { state: 'paused' }, shown: false },
  {
    title: 'held by a pause of all of nixie',
    task: { state: 'running', isPausedByNixie: true },
    shown: false,
  },
  {
    title: 'held so while a request to the model is out',
    task: { state: 'running', isPausedByNixie: true, isAsking: true },
    shown: true,
  },
] as const)('it shows an open turn at work in a task that is $title: $shown', async (row) => {
  const ctx = setupTest(buildMockWholeTask(row.task));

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

test('it hides the task when the first read after an erase fails', async () => {
  const ctx = setupTest(buildMockWholeTask());
  const rendered = renderLivePages({ stub: ctx.stub, module: tasksModule, path: '/tasks/task-1' });

  await rendered.findByText('Water each fern.');

  ctx.stub.updateResult('tasks.read', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the store is full',
  });

  await rendered.readAgainAfterErase('tasks.read');
  await rendered.findByText(/^The task did not load/u);

  expect(rendered.queryByText('Water each fern.')).toBeNull();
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

test('it still offers Forget when a stopped task has unreadable words', async () => {
  const ctx = setupTest(buildMockWholeTask({ name: null, brief: null, state: 'stopped' }));

  const rendered = renderLivePages({
    stub: ctx.stub,
    module: tasksModule,
    path: '/tasks/task-1',
  });

  await rendered.findByRole('heading', { name: 'Task name unavailable' });
  await ctx.user.click(rendered.getByRole('button', { name: 'Forget' }));

  expect(rendered.getByText('Its brief is unavailable.')).toBeInTheDocument();

  expect(rendered.getByRole('group', { name: 'Forget this task' })).toHaveTextContent(
    'Stop and forget this task for good?',
  );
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
  await rendered.findByRole('form', { name: 'Change this task' });

  ctx.stub.updateResult('tasks.read', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'not-found' },
  });

  await rendered.readAgainAfterErase('tasks.read');
  await rendered.findByText(/No task has this ID/u);

  expect(rendered.queryByRole('form', { name: 'Change this task' })).toBeNull();
});

test('it keeps what you typed in the change form when the task is forgotten elsewhere', async () => {
  const ctx = setupTest(buildMockWholeTask({ places: ['address kim@shop.example'] }));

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
  await rendered.findByText(/No task has this ID/u);

  expect(rendered.getByRole('textbox', { name: 'Brief' })).toHaveValue('Water each fern. Twice.');
  expect(rendered.queryByDisplayValue('address kim@shop.example')).toBeNull();
});

test('it drops the preview when only the whole message confirms the forget', async () => {
  const ctx = setupTest(buildMockWholeTask());
  const entry = { messageID: 'm-2', who: 'assistant', atMs: 200 } as const;

  ctx.stub.updateValueByInput('threads.read', (input) => ({
    entries: [
      pickField(input, 'messageID') === undefined
        ? { ...entry, text: 'Misted the', isCut: true }
        : { ...entry, text: null, isCut: false },
    ],
    next: null,
  }));

  const rendered = ctx.render();

  await rendered.findByText('— forgotten');

  expect(rendered.queryByText('Misted the')).toBeNull();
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
    erasedSubject: { type: 'threads.message', id: entry.messageID },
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

  const rendered = renderLivePages({ stub: ctx.stub, module: tasksModule, path: '/tasks/task-1' });

  const change = await rendered.findByRole('button', { name: 'Change' });

  await ctx.user.click(change);

  await ctx.user.type(
    rendered.getByRole('textbox', { name: /^Places/u }),
    'address kim@shop.example',
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Save the change' }));

  const offer = await rendered.findByRole('region', { name: 'Allow what the task does' });

  expect(offer.textContent).toBe('A rule refuses these places:address kim@shop.example');

  ctx.stub.updateResult('tasks.read', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'not-found' },
  });

  await rendered.readAgainAfterErase('tasks.read');
  await rendered.findByText(/No task has this ID/u);

  expect(offer).not.toBeInTheDocument();
});

test('it says that other records stay before you confirm a forget', async () => {
  const ctx = setupTest(buildMockWholeTask());
  const rendered = ctx.render();

  const forget = await rendered.findByRole('button', { name: 'Forget' });

  await ctx.user.click(forget);

  const asked = rendered.getByRole('group', { name: 'Forget this task' });

  await waitFor(() => {
    expect(within(asked).getByRole('button', { name: 'Forget for good' })).toBeEnabled();
  });

  expect(asked).toHaveTextContent(
    'Stop and forget this task for good? nixie erases its name, its brief, its reports and the transcript of its work. Reports already delivered and files it saved stay. Other records and past conversations stay.',
  );
});

test('it warns of older backups once the task is forgotten, and not before', async () => {
  const ctx = setupTest(buildMockWholeTask());

  ctx.stub.updateValue('tasks.forget', { kind: 'forgotten' });

  const rendered = ctx.render();

  const ask = await rendered.findByRole('button', { name: 'Forget' });

  await ctx.user.click(ask);

  const forget = rendered.getByRole('button', { name: 'Forget for good' });

  await waitFor(() => {
    expect(forget).toBeEnabled();
  });

  const early = rendered.queryByText(
    'Restoring an older backup can bring it back. Delete older backups to prevent that.',
  );

  await ctx.user.click(forget);

  const line = await rendered.findByText(
    'Restoring an older backup can bring it back. Delete older backups to prevent that.',
  );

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

test('it hides the previous confirmation when the next task message is refused', async () => {
  const ctx = setupTest(buildMockWholeTask());
  const rendered = ctx.render();

  const box = await rendered.findByRole('textbox', { name: 'Message to the task' });

  await ctx.user.type(box, 'Check the bulbs.{Enter}');
  await rendered.findByText('It reads this when it starts next.');

  ctx.stub.updateResult('tasks.post', {
    kind: 'denied',
    actionID: 'action-2',
    reason: { text: 'quiet hours', credits: [] },
  });

  await ctx.user.type(box, 'Check the seedlings.{Enter}');
  await rendered.findByText(/quiet hours/u);

  expect(rendered.queryByText('It reads this when it starts next.')).toBeNull();
});

test('it finds the task that stopped this one beyond the first activity page', async () => {
  const ctx = setupTest(buildMockWholeTask({ state: 'stopped', endedAtMs: 1_800_000_000_000 }));

  const stop = buildMockActionRecord({
    operation: 'tasks.stop',
    cause: [{ type: 'tasks.task', id: 'task-9' }],
    reads: [{ type: 'tasks.task', id: 'task-1' }],
  });

  ctx.stub.updateValueByInput('kernel.activity', (input) => {
    if (pickField(input, 'fromMs') !== undefined) {
      return buildMockActivityPage([]);
    }

    const first = isRecord(input) && input['beforeSeq'] === undefined;

    return {
      records: first ? [buildMockActionRecord()] : [stop],
      nextAfterSeq: 0,
      nextBeforeSeq: first ? 12 : null,
      hasMore: first,
      isStoppedEarly: false,
    };
  });

  const rendered = ctx.render();

  const line = await rendered.findByText('Stopped by');

  expect(within(line).getByRole('link')).toHaveTextContent('Moss watch');
});

test('it stops looking for a missing stop on the last activity page with a cursor', async () => {
  const ctx = setupTest(buildMockWholeTask({ state: 'stopped', endedAtMs: 1_800_000_000_000 }));

  ctx.stub.updateValueByInput('kernel.activity', (input) => ({
    records: [buildMockActionRecord()],
    nextAfterSeq: 12,
    nextBeforeSeq: isRecord(input) && input['beforeSeq'] === undefined ? 12 : null,
    hasMore: false,
    isStoppedEarly: false,
  }));

  const rendered = ctx.render();

  await rendered.findByText('This task has ended, so it takes no more messages.');

  expect(
    ctx.stub.calls.filter(
      (call) =>
        call.operation === 'kernel.activity' && pickField(call.input, 'fromMs') === undefined,
    ),
  ).toHaveLength(1);
});

test('it says when undoing the schedule stopped the task', async () => {
  const ctx = setupTest(buildMockWholeTask({ state: 'stopped', endedAtMs: 1_800_000_000_000 }));

  ctx.stub.updateValue('kernel.activity', {
    records: [
      buildMockActionRecord({
        operation: 'tasks.undo',
        reads: [{ type: 'tasks.task', id: 'task-1' }],
      }),
    ],
    nextAfterSeq: 5,
    nextBeforeSeq: 5,
    hasMore: false,
    isStoppedEarly: false,
  });

  const rendered = ctx.render();

  await expect(rendered.findByText('You undid the schedule.')).resolves.toBeInTheDocument();
});

test('it names the assistant that stopped the task', async () => {
  const ctx = setupTest(buildMockWholeTask({ state: 'stopped', endedAtMs: 1_800_000_000_000 }));

  ctx.stub.updateValue('kernel.actors', [
    { id: 'assistant-1', role: 'assistant', label: 'the assistant' },
  ]);

  ctx.stub.updateValue('kernel.activity', {
    records: [
      {
        ...buildMockAction({ id: 'stop-1', result: 'done', sentence: 'Stop a task' }),
        operation: 'tasks.stop',
        actorID: 'assistant-1',
        reads: [{ type: 'tasks.task', id: 'task-1' }],
      },
    ],
    nextAfterSeq: 0,
    nextBeforeSeq: null,
    hasMore: false,
    isStoppedEarly: false,
  });

  const rendered = ctx.render();

  await expect(rendered.findByText('Stopped by the assistant')).resolves.toBeInTheDocument();
});

test('it offers only a forget of a task that ended, and says that it takes no more messages', async () => {
  const ctx = setupTest(buildMockWholeTask({ state: 'stopped', endedAtMs: 1_800_000_000_000 }));

  ctx.stub.updateValue('agent.turns', []);

  const rendered = ctx.render();

  await rendered.findByText('This task has ended, so it takes no more messages.');

  expect({
    box: rendered.queryByRole('textbox', { name: 'Message to the task' }),
    buttons: rendered.getAllByRole('button').map((button) => button.textContent),
  }).toStrictEqual({ box: null, buttons: ['Forget'] });
});

test.each([
  {
    label: 'Pause',
    state: 'running',
    operation: 'kernel.pause',
    input: { only: { type: 'tasks.task', id: 'task-1' } },
    failure: 'The task did not pause.',
  },
  {
    label: 'Resume',
    state: 'paused',
    operation: 'kernel.resume',
    input: { only: { type: 'tasks.task', id: 'task-1' } },
    failure: 'The task did not resume.',
  },
  {
    label: 'Interrupt',
    state: 'running',
    operation: 'agent.interrupt',
    input: { threadID: 'tasks/task-1' },
    failure: 'The turn was not interrupted.',
  },
] as const)(
  'it says so when $label fails for this task, and sends it again on the next press',
  async (row) => {
    const ctx = setupTest(buildMockWholeTask({ state: row.state }));

    ctx.stub.updateResult(row.operation, { kind: 'stopped', hasBegun: true });

    const rendered = ctx.render();

    const button = await rendered.findByRole('button', { name: row.label });

    await ctx.user.click(button);

    const alert = await rendered.findByRole('alert');

    const text = alert.textContent;

    ctx.stub.updateResult(row.operation, { kind: 'done', actionID: 'action-1', value: null });

    const again = rendered.getByRole('button', { name: row.label });

    await waitFor(() => {
      expect(again).toBeEnabled();
    });

    await ctx.user.click(again);

    await waitFor(() => {
      expect(rendered.queryByRole('alert')).toBeNull();
    });

    expect({
      text,
      sent: ctx.stub.calls
        .filter((call) => call.operation === row.operation)
        .map((call) => call.input),
    }).toStrictEqual({
      text: expect.stringMatching(new RegExp(`^${row.failure} nixie `, 'u')),
      sent: [row.input, row.input],
    });
  },
);

test('it shows what a tool was given and what came back once you open it', async () => {
  const ctx = setupTest(buildMockWholeTask());

  ctx.stub.updateValue('kernel.result', {
    result: { kind: 'done', actionID: 'a-1', value: { litres: 4 } },
    input: { kind: 'present', value: { bed: 'fern corner' } },
  });

  const rendered = ctx.render();

  const used = await rendered.findByText('Used 1 tool');

  await ctx.user.click(used);

  const tool = rendered.getByRole('button', { name: 'shed_mist — done' });

  const before = {
    expanded: tool.getAttribute('aria-expanded'),
    reads: ctx.stub.calls.filter((call) => call.operation === 'kernel.result').length,
  };

  await ctx.user.click(tool);

  const input = await rendered.findByRole('region', { name: 'Input' });

  expect({
    before,
    expanded: tool.getAttribute('aria-expanded'),
    input: input.textContent,
    result: rendered.getByRole('region', { name: 'Result' }).textContent,
  }).toStrictEqual({
    before: { expanded: 'false', reads: 0 },
    expanded: 'true',
    input: expect.stringContaining('fern corner'),
    result: expect.stringContaining('litres'),
  });
});

test('it shows what the task is doing now in place of At work, until the line goes', async () => {
  const ctx = setupTest(buildMockWholeTask({ state: 'running' }));

  ctx.stub.updateValue('agent.turns', [buildMockTurn({ endedAtMs: null, outcome: null })]);

  const rendered = ctx.render();

  await rendered.findByText('At work…');

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 1, feedID: 'feed-1' });

  ctx.streams.opened[0]?.push({
    kind: 'preview',
    preview: {
      kind: 'feature',
      name: 'workingline',
      threadID: 'tasks/task-1',
      value: 'Counting the ferns…',
    },
  });

  await rendered.findByText('Counting the ferns…');

  const during = rendered.queryByText('At work…');

  ctx.streams.opened[0]?.push({
    kind: 'preview',
    preview: { kind: 'feature', name: 'workingline', threadID: 'tasks/task-1', value: null },
  });

  await rendered.findByText('At work…');

  expect({ during, after: rendered.queryByText('Counting the ferns…') }).toStrictEqual({
    during: null,
    after: null,
  });
});

test.each([
  ['failed', 'This turn failed.'],
  ['interrupted', 'This turn was interrupted.'],
  ['limit', 'This turn stopped at its limit of steps.'],
] as const)('it says that a turn with no tools ended as %s', async (outcome, text) => {
  const ctx = setupTest(buildMockWholeTask());

  ctx.stub.updateValue('agent.turns', [buildMockTurn({ outcome })]);

  const rendered = ctx.render();

  await expect(rendered.findByText(text)).resolves.toBeInTheDocument();
});

test('it adds the earlier messages above when you ask for them', async () => {
  const ctx = setupTest(buildMockWholeTask());

  ctx.stub.updateValue('agent.turns', []);

  ctx.stub.updateValue('threads.read', {
    entries: [{ messageID: 'm-9', who: 'assistant', atMs: 900, text: 'Newest.', isCut: false }],
    next: 'older',
  });

  const rendered = ctx.render();

  const earlier = await rendered.findByRole('button', { name: 'Show earlier messages' });

  ctx.stub.updateValue('threads.read', {
    entries: [{ messageID: 'm-1', who: 'user', atMs: 100, text: 'Mist them.', isCut: false }],
    next: null,
  });

  await ctx.user.click(earlier);
  await rendered.findByText('Mist them.');

  expect({
    messages: rendered.getByRole('list', { name: 'Messages' }).textContent,
    more: rendered.queryByRole('button', { name: 'Show earlier messages' }),
  }).toStrictEqual({ messages: 'YouMist them.The taskNewest.', more: null });
});

test('it shows the whole of a long message, and says when a message was forgotten', async () => {
  const ctx = setupTest(buildMockWholeTask());

  ctx.stub.updateValue('agent.turns', []);

  ctx.stub.updateValueByInput('threads.read', (input) => ({
    entries:
      isRecord(input) && 'messageID' in input
        ? [
            {
              messageID: 'm-1',
              who: 'user',
              atMs: 100,
              text: 'Mist them, then count them.',
              isCut: false,
            },
          ]
        : [
            { messageID: 'm-2', who: 'assistant', atMs: 200, text: null, isCut: false },
            { messageID: 'm-1', who: 'user', atMs: 100, text: 'Mist them,', isCut: true },
          ],
    next: null,
  }));

  const rendered = ctx.render();

  await rendered.findByText('Mist them, then count them.');

  expect(rendered.getByRole('list', { name: 'Messages' })).toHaveTextContent(
    /^YouMist them, then count them\.The task— forgotten$/u,
  );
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

test.each([
  { title: 'the words the task sent', atMs: 150, target: 'Seven pears.' },
  { title: 'the original entry when the times tie', atMs: 100, target: 'Is the moss dry?' },
])('it opens at $title and shows the answer outside the tool details', async (row) => {
  const ctx = setupTest(buildMockWholeTask());
  const scroll = spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(() => {});

  onTestFinished(() => {
    scroll.mockRestore();
  });

  ctx.stub.updateValue('agent.turns', [
    buildMockTurn({
      startedAtMs: 101,
      endedAtMs: 200,
      tools: [{ name: 'tasks_message', outcome: 'done', actionID: 'a-1' }],
    }),
  ]);

  const sent = buildMockActionRecord({
    id: 'a-1',
    operation: 'tasks.send',
    cause: [{ type: 'threads.thread', id: 'tasks/task-1' }],
    atMs: row.atMs,
    summary: {
      sentence: 'Message the conversation',
      fields: [{ label: 'Message', value: 'Seven pears.' }],
    },
    sources: [{ type: 'threads.message', id: 'm-3' }],
  });

  ctx.stub.updateValue(
    'kernel.activity',
    buildMockActivityPage([
      sent,
      { ...sent, id: 'a-2', summary: null },
      { ...sent, id: 'a-3', result: 'rejected' },
      {
        ...sent,
        id: 'a-5',
        summary: {
          sentence: 'Message a task',
          fields: [
            { label: 'Task', value: 'Orchard' },
            { label: 'Message', value: 'Other count.' },
          ],
        },
      },
      { ...sent, id: 'a-4', cause: [{ type: 'threads.thread', id: 'tasks/task-2' }] },
    ]),
  );

  const held = ctx.stub.hold('kernel.activity');
  const rendered = ctx.render();

  await rendered.findByText('Misted.');
  await rendered.router.navigate({ to: '/', hash: `at-${String(row.atMs)}` });

  held.resolve();

  const words = await rendered.findByText('Seven pears.');

  expect({
    opened: scroll.mock.contexts.map(
      (item) => item === rendered.getByText(row.target).closest('li'),
    ),
    details: words.closest('details'),
    lines: rendered.getByRole('list', { name: 'Messages' }).textContent,
  }).toStrictEqual({
    opened: [true],
    details: null,
    lines:
      'Moss watchIs the moss dry?To the conversationSeven pears.The taskMisted.Used 1 tooltasks_message — done',
  });
});

test('it opens the delivered message even after the sending turn has left the turn list', async () => {
  const ctx = setupTest(buildMockWholeTask());
  const scroll = spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(() => {});

  onTestFinished(() => {
    scroll.mockRestore();
  });

  ctx.stub.updateValue('threads.read', {
    entries: [{ messageID: 'm-1', who: 'user', atMs: 100, text: 'Check the plums.', isCut: false }],
    next: 'older',
  });

  const sent = buildMockActionRecord({
    operation: 'tasks.send',
    cause: [{ type: 'threads.thread', id: 'tasks/task-1' }],
    atMs: 50,
    rulings: [
      {
        check: 'answer',
        phase: 'commit',
        ruling: { kind: 'allow', reason: { text: 'Approved.', credits: [] } },
        atMs: 200,
      },
    ],
    summary: {
      sentence: 'Message the conversation',
      fields: [{ label: 'Message', value: 'Six plums.' }],
    },
    sources: [{ type: 'threads.message', id: 'm-4' }],
  });

  ctx.stub.updateValueByInput('kernel.activity', (input) => {
    const records = pickField(input, 'toMs') === 100 ? [sent] : [];

    return buildMockActivityPage(records);
  });

  const rendered = ctx.render();

  await rendered.findByText('Check the plums.');
  await rendered.router.navigate({ to: '/', hash: 'at-200' });

  const words = await rendered.findByText('Six plums.');

  await waitFor(() => {
    expect(scroll.mock.contexts[0]).toBe(words.closest('li'));
  });
});

test('it removes the words a task sent when the sending action is forgotten', async () => {
  const ctx = setupTest(buildMockWholeTask());

  ctx.stub.updateValue(
    'kernel.activity',
    buildMockActivityPage([
      buildMockActionRecord({
        operation: 'tasks.send',
        id: 'sent-1',
        cause: [{ type: 'threads.thread', id: 'tasks/task-1' }],
        atMs: 150,
        summary: {
          sentence: 'Message the conversation',
          fields: [{ label: 'Message', value: 'Nine ferns.' }],
        },
        sources: [{ type: 'threads.message', id: 'm-5' }],
      }),
    ]),
  );

  const rendered = ctx.render();

  await rendered.findByText('Nine ferns.');

  ctx.stub.hold('kernel.activity');

  ctx.streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({
      eventKind: 'events.erased',
      subject: { type: 'kernel.action', id: 'sent-1' },
    }),
  });

  await waitFor(() => {
    expect(rendered.queryByText('Nine ferns.')).toBeNull();
  });
});

test.each([100, 101])(
  'it opens the thread at %i even when its actions fail to load',
  async (atMs) => {
    const ctx = setupTest(buildMockWholeTask());
    const scroll = spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(() => {});

    onTestFinished(() => {
      scroll.mockRestore();
    });

    ctx.stub.updateResult('kernel.activity', {
      kind: 'failed',
      actionID: 'a-1',
      reason: 'Unavailable.',
    });

    const rendered = ctx.render();

    await rendered.findByText(/^The messages it sent did not load/u);
    await rendered.router.navigate({ to: '/', hash: `at-${atMs}` });

    await waitFor(() => {
      expect(scroll.mock.contexts[0]).toBe(rendered.getByText('Is the moss dry?').closest('li'));
    });
  },
);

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
  ['kernel.activity', 'The messages it sent did not load.'],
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

test('it opens only the approval from the task thread on screen and keeps its draft through a failed refresh', async () => {
  const ctx = setupTest(buildMockWholeTask());
  const timer = buildStubTimer();

  const questions = [
    buildMockQuestion({
      id: 'question-1',
      cause: [{ type: 'threads.thread', id: 'tasks/task-1' }],
      description: {
        kind: 'drawn',
        value: { sentence: 'Mist the ferns', fields: [] },
        version: 'version-1',
      },
    }),
    buildMockQuestion({
      id: 'question-2',
      cause: [{ type: 'threads.thread', id: 'tasks/task-2' }],
    }),
  ];

  ctx.stub.updateValue('kernel.questions', questions);

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
        <PopupThreadsProvider>
          <QuestionPopup />
          <TaskPage taskID="task-1" threadID={null} />
        </PopupThreadsProvider>
      </UnsentProvider>
    </LiveProvider>,
    {
      modules: [tasksModule],
      nixie: {
        ...ctx.stub.nixie,
        startTimer: timer.startTimer,
        client: { ...ctx.stub.nixie.client, follow: ctx.streams.clientFollow },
      },
    },
  );

  const popup = await rendered.findByRole('complementary', { name: 'Approval' });

  const cards = within(popup).getAllByRole('region', { hidden: true });

  expect(cards.map((card) => card.textContent)).toStrictEqual([
    expect.stringMatching(/^Mist the ferns/u),
  ]);

  const reject = within(popup).getByRole('button', { name: 'Reject' });

  act(() => {
    timer.advance(700);
  });

  await waitFor(() => {
    expect(reject).toBeEnabled();
  });

  await ctx.user.click(reject);

  const note = rendered.getByRole('textbox', { name: 'Note (optional)' });

  await ctx.user.type(note, 'Not today');

  ctx.stub.updateResult('tasks.read', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the store is full',
  });

  ctx.streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({ eventKind: 'tasks.changed' }),
  });

  await rendered.findByText(/^The task did not load/u);

  expect(rendered.queryByText('Water each fern.')).toBeNull();

  ctx.stub.updateValue('tasks.read', buildMockWholeTask());

  await ctx.user.click(rendered.getByRole('button', { name: 'Load it again' }));
  await rendered.findByText('Water each fern.');

  expect(rendered.getByRole('textbox', { name: 'Note (optional)' })).toHaveValue('Not today');

  for (const operation of ['tasks.read', 'kernel.questions'] as const) {
    ctx.stub.updateResult(operation, {
      kind: 'failed',
      actionID: 'action-2',
      reason: 'the store is full',
    });
  }

  ctx.streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({
      eventKind: 'events.erased',
      subject: { type: 'tasks.task', id: 'task-1' },
    }),
  });

  ctx.streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({
      seq: 2,
      eventKind: 'events.erased',
      subject: { type: 'kernel.action', id: 'subject-1' },
    }),
  });

  await waitFor(() => {
    act(() => {
      timer.advance(burstQuietMs);
    });

    expect(rendered.getByText(/^The task did not load/u)).toBeInTheDocument();
    expect(rendered.queryByText('Mist the ferns')).toBeNull();
  });

  ctx.stub.updateValue('tasks.read', buildMockWholeTask());
  ctx.stub.updateValue('kernel.questions', questions);

  await waitFor(() => {
    act(() => {
      timer.advance(1000);
    });

    expect(rendered.getByRole('textbox', { name: 'Note (optional)' })).toHaveValue('Not today');
  });
});

test('it adds a line with Shift+Enter and sends with Enter', async () => {
  const ctx = setupTest(buildMockWholeTask());
  const rendered = ctx.render();

  const box = await rendered.findByRole('textbox', { name: 'Message to the task' });

  await ctx.user.type(box, 'Mist the moss.{Shift>}{Enter}{/Shift}Then wait.{Enter}');

  expect(ctx.stub.calls).toContainEqual(
    expect.objectContaining({
      operation: 'tasks.post',
      input: expect.objectContaining({ to: 'task-1', text: 'Mist the moss.\nThen wait.' }),
    }),
  );
});
