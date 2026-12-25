import { expect, onTestFinished, spyOn, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { LiveProvider } from '../../system/live/live-provider.tsx';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { UnsentProvider } from '../../system/unsent/unsent-provider.tsx';
import { TaskPage } from './task-page.tsx';
import { tasksModule } from './tasks-module.tsx';
import { buildMockTurn } from './test-utils/build-mock-turn.ts';
import { buildMockWholeTask } from './test-utils/build-mock-whole-task.ts';
import type { WholeTask } from './types.ts';

function setupTest(task: WholeTask) {
  const stub = buildStubNixie({
    'tasks.read': task,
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
    'tasks.read-unwoken': { unwoken: [] },
    'agent.turns': [
      buildMockTurn({
        endedAtMs: 200,
        tools: [{ name: 'shed_mist', outcome: 'done', actionID: 'a-1' }],
      }),
    ],
    'tasks.change': {
      kind: 'changed',
      firstAtMs: null,
      replaced: [],
      rules: {
        changes: ['Let it use shed_dig'],
        mayStillAsk: [],
        refused: [],
        refusedPlaces: [],
        elsewhere: '',
      },
    },
    'rules.grant-task': { rules: ['rule-1'] },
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
    render: () =>
      renderWithRouter(
        <LiveProvider onRefused={() => {}}>
          <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
            <TaskPage taskID="task-1" />
          </UnsentProvider>
        </LiveProvider>,
        { nixie: stub.nixie, modules: [tasksModule] },
      ),
  };
}

test('it shows what the task read and said, with who said it and what each turn used', async () => {
  const ctx = setupTest(buildMockWholeTask());
  const rendered = ctx.render();

  const messages = await rendered.findByRole('list', { name: 'Messages' });

  await within(messages).findByText('Used 1 tool');

  expect({
    text: messages.textContent,
    read: ctx.stub.calls.find((call) => call.operation === 'threads.read')?.input,
  }).toStrictEqual({
    text: 'Another taskIs the moss dry?The taskMisted.Used 1 toolshed_mist — done',

    // Left out, include would leave out what other tasks said.
    read: expect.objectContaining({ include: ['user', 'assistant', 'others'] }),
  });
});

test('it marks a message between tasks that woke nobody', async () => {
  const ctx = setupTest(buildMockWholeTask());

  ctx.stub.updateValue('tasks.read-unwoken', { unwoken: ['m-1'] });

  const rendered = ctx.render();

  const mark = await rendered.findByText('This did not wake its reader.');

  expect(mark.closest('li')?.textContent).toBe(
    'Another taskThis did not wake its reader.Is the moss dry?',
  );
});

test.each([
  [true, /^pause requested/u],
  [false, /^paused/u],
])('it shows a pause with a step under way: %p', async (isStepping, text) => {
  const ctx = setupTest(buildMockWholeTask({ state: 'paused', isStepping }));

  // The pause leaves the turn open, whatever its step does.
  ctx.stub.updateValue('agent.turns', [buildMockTurn({ endedAtMs: null, outcome: null })]);

  const rendered = ctx.render();

  await expect(rendered.findByText(text)).resolves.toBeInTheDocument();
});

test('it changes only what you edited, then offers the rules that the change took back', async () => {
  const ctx = setupTest(buildMockWholeTask());
  const rendered = ctx.render();

  const change = await rendered.findByRole('button', { name: 'Change' });

  await ctx.user.click(change);

  const brief = rendered.getByRole('textbox', { name: 'Brief' });

  await ctx.user.clear(brief);
  await ctx.user.type(brief, 'Mist the moss.');
  await ctx.user.click(rendered.getByRole('button', { name: 'Save the change' }));

  const allow = await rendered.findByRole('button', { name: 'Allow these' });

  await ctx.user.click(allow);
  await rendered.findByText('The task may do these without asking you.');

  expect(ctx.stub.calls).toIncludeAllPartialMembers([
    { operation: 'tasks.change', input: { taskID: 'task-1', brief: 'Mist the moss.' } },
    { operation: 'rules.grant-task', input: { taskID: 'task-1' } },
  ]);
});

test('it offers the rules of a second change anew after you allowed the first', async () => {
  const ctx = setupTest(buildMockWholeTask());
  const rendered = ctx.render();

  for (const words of ['Mist the moss.', 'Mist the ferns.']) {
    const change = await rendered.findByRole('button', { name: 'Change' });

    await ctx.user.click(change);

    const brief = rendered.getByRole('textbox', { name: 'Brief' });

    await ctx.user.clear(brief);
    await ctx.user.type(brief, words);
    await ctx.user.click(rendered.getByRole('button', { name: 'Save the change' }));

    const allow = await rendered.findByRole('button', { name: 'Allow these' });

    await ctx.user.click(allow);
    await rendered.findByText('The task may do these without asking you.');
  }

  const grants = ctx.stub.calls.filter((call) => call.operation === 'rules.grant-task');

  expect(grants).toHaveLength(2);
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
      ],
    }),
  );

  const rendered = ctx.render();

  const unread = await rendered.findByRole('region', { name: 'Waiting for its next start' });

  const items = within(unread).getAllByRole('listitem');

  expect(items.map((item) => item.textContent)).toStrictEqual([
    expect.stringMatching(/^You .*Skip the moss\.$/u),
    expect.stringMatching(/^The conversation .*Bring a cloth\.$/u),
    expect.stringMatching(/^Another task .*— forgotten$/u),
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

test('it asks your yes to a change that waits, and lists the places that a rule refuses', async () => {
  const ctx = setupTest(buildMockWholeTask({ card: 'yes' }));

  ctx.stub.updateValue('tasks.change', {
    kind: 'waits',
    rules: {
      changes: [],
      mayStillAsk: [],
      refused: [],
      refusedPlaces: ['address kim@shop.example'],
      elsewhere: '',
    },
    replaced: [],
  });

  const rendered = ctx.render();

  const change = await rendered.findByRole('button', { name: 'Change' });

  await ctx.user.click(change);
  await ctx.user.type(rendered.getByRole('textbox', { name: /^Most turns/u }), '9');
  await ctx.user.click(rendered.getByRole('button', { name: 'Save the change' }));

  const offer = await rendered.findByRole('region', { name: 'Allow what the task does' });

  const shown = offer.textContent;

  await ctx.user.click(within(offer).getByRole('button', { name: 'Agree to the change' }));
  await rendered.findByText('The task changed.');

  expect({ shown, last: ctx.stub.calls.map((call) => call.operation) }).toStrictEqual({
    shown: expect.stringMatching(
      /^The change waits for your yes\..*A rule refuses these places:address kim@shop\.example/u,
    ),
    last: expect.arrayContaining(['rules.grant-task']),
  });
});

test('it says which parts of a change wait for your yes', async () => {
  const ctx = setupTest(buildMockWholeTask({ card: 'yes', waitingChange: ['Tools', 'Places'] }));
  const rendered = ctx.render();

  const link = await rendered.findByRole('link', { name: 'waits for your yes' });

  expect(link.closest('p')).toHaveTextContent(
    'A change waits for your yes: Tools, Places. The task goes on as it is until then.',
  );
});

test('it opens the card again for a task that you said no to', async () => {
  const ctx = setupTest(buildMockWholeTask({ card: 'no' }));

  ctx.stub.updateValue('tasks.ask-again', { kind: 'asked-again', rules: null });

  const rendered = ctx.render();

  const again = await rendered.findByRole('button', { name: 'Show me the card again' });

  await ctx.user.click(again);
  await rendered.findByText(/^The card/u);

  expect(ctx.stub.calls).toContainEqual(
    expect.objectContaining({ operation: 'tasks.ask-again', input: { taskID: 'task-1' } }),
  );
});
