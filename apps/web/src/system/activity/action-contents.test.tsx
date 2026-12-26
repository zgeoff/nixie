import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { WebModule } from '../modules/types.ts';
import { buildMockActionRecord } from '../test-utils/build-mock-action-record.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { render } from '../test-utils/render.tsx';
import { ActionContents } from './action-contents.tsx';
import type { ActionRecord } from './types.ts';

function setupTest(record: Partial<ActionRecord> = {}) {
  const stub = buildStubNixie({
    'kernel.activity': {
      records: [buildMockActionRecord({ id: 'action-1', ...record })],
      nextAfterSeq: 1,
      nextBeforeSeq: null,
      hasMore: false,
      isStoppedEarly: false,
    },
    'kernel.result': {
      result: { kind: 'done', actionID: 'action-1', value: { stdout: 'nine\nten' } },
      input: { kind: 'present', value: { program: 'a = 9' } },
      card: null,
    },
  });

  const user = userEvent.setup();

  return {
    stub,
    user,

    // Shows the action as the conversation does, and presses Forget once.
    openForget: async (modules: readonly WebModule<string>[] = []) => {
      const rendered = render(
        <ActionContents actionID="action-1" offersForget shows="input-and-result" />,
        { nixie: stub.nixie, modules },
      );

      const forget = await rendered.findByRole('button', { name: 'Forget' });

      await user.click(forget);

      return rendered;
    },
  };
}

test.each(['input', 'input-and-result'] as const)(
  'it offers no forget with the %s unless its place asks for one',
  async (shows) => {
    const ctx = setupTest();

    const rendered = render(<ActionContents actionID="action-1" shows={shows} />, {
      nixie: ctx.stub.nixie,
    });

    await rendered.findByRole('region', { name: 'Input' });

    expect(rendered.queryByRole('button', { name: 'Forget' })).toBeNull();
  },
);

test('it shows what an action was given once you load a failed read again', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('kernel.result', { kind: 'stopped', hasBegun: false });

  const rendered = render(<ActionContents actionID="action-1" shows="input-and-result" />, {
    nixie: ctx.stub.nixie,
  });

  const alert = await rendered.findByRole('alert');

  const text = alert.textContent;

  ctx.stub.updateValue('kernel.result', {
    result: { kind: 'done', actionID: 'action-1', value: { stdout: 'nine' } },
    input: { kind: 'present', value: { program: 'a = 9' } },
    card: null,
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Load it again' }));

  const input = await rendered.findByRole('region', { name: 'Input' });

  expect({ text, input: input.textContent }).toStrictEqual({
    text: expect.stringMatching(/^This did not load\. nixie is stopping/u),
    input: expect.stringContaining('a = 9'),
  });
});

test('it forgets an action, and drops its words with no live updates', async () => {
  const ctx = setupTest();

  const rendered = await ctx.openForget();
  const confirm = await rendered.findByRole('button', { name: 'Forget for good' });

  await waitFor(() => {
    expect(confirm).toBeEnabled();
  });

  ctx.stub.updateValue('kernel.forget', {
    erasedEvents: 2,
    erasedResults: 1,
    withdrawnQuestions: 0,
    abandonedSends: 0,
    mayLeaveQuotes: true,
  });

  ctx.stub.updateValue('kernel.result', {
    result: {
      kind: 'failed',
      actionID: 'action-1',
      reason: 'the result of this action was forgotten',
    },
    input: { kind: 'forgotten' },
    card: null,
  });

  await ctx.user.click(confirm);
  await rendered.findByText('This was forgotten.');

  expect({
    forgets: ctx.stub.calls
      .filter((call) => call.operation === 'kernel.forget')
      .map((call) => call.input),
    words: rendered.queryByText('nine', { exact: false }),
    notice: rendered.getByRole('status').textContent,
    forget: rendered.queryByRole('button', { name: 'Forget' }),
  }).toStrictEqual({
    forgets: [{ subject: { type: 'kernel.action', id: 'action-1' } }],
    words: null,
    notice: 'One of its records was damaged, so a message that quotes it may stay.',
    forget: null,
  });
});

test('it forgets nothing when you press Keep', async () => {
  const ctx = setupTest();

  const rendered = await ctx.openForget();
  const keep = await rendered.findByRole('button', { name: 'Keep' });

  await ctx.user.click(keep);
  await rendered.findByRole('button', { name: 'Forget' });

  expect(ctx.stub.calls.map((call) => call.operation)).not.toContain('kernel.forget');
});

test.each([
  {
    name: 'a tool call',
    record: {
      operation: 'garden.water',
      cause: [{ type: 'threads.thread', id: 'conversation' }],
    },
    stays: 'What nixie wrote to make this call stays in its own record. ',
  },
  {
    name: 'a program',
    record: {
      operation: 'code.run',
      cause: [{ type: 'threads.thread', id: 'conversation' }],
    },
    stays:
      "The program stays in nixie's own record, and the caption of each file it sent stays too. ",
  },
  {
    name: 'your own action, which no call began',
    record: {
      operation: 'garden.water',
      actorID: 'actor-you',
      cause: [{ type: 'threads.thread', id: 'conversation' }],
    },
    stays: '',
  },
])('it says what stays of $name ahead of what may repeat it', async (row) => {
  const ctx = setupTest(row.record);

  const rendered = await ctx.openForget([{ name: 'shed', programOperations: ['code.run'] }]);
  const dialog = await rendered.findByRole('group', { name: 'Forget this action' });

  await waitFor(() => {
    expect(dialog).toHaveTextContent(
      `An action that has not happened yet never will. ${row.stays}Other text that repeats it stays`,
    );
  });
});

test('it leaves what stays to the module that gives its own forget', async () => {
  const ctx = setupTest({ cause: [{ type: 'threads.thread', id: 'conversation' }] });

  const rendered = await ctx.openForget([
    {
      name: 'shed',
      describeForget: () =>
        Promise.resolve({
          lines: [{ sentence: 'The whole job goes.', items: [] }],
          forget: { operation: 'code.forget', input: { run: 'run-1' } },
        }),
    },
  ]);

  await rendered.findByText('The whole job goes.');

  expect(rendered.getByRole('group', { name: 'Forget this action' })).toHaveTextContent(
    'never will. Other text that repeats it stays',
  );
});

test('it says that the files of a program may stay when nixie cannot check them or read the action again', async () => {
  const ctx = setupTest({ operation: 'code.run' });

  ctx.stub.updateValue('kernel.activity', {
    records: [],
    nextAfterSeq: 1,
    nextBeforeSeq: null,
    hasMore: false,
    isStoppedEarly: false,
  });

  const rendered = await ctx.openForget([
    {
      name: 'shed',
      programOperations: ['code.run'],
      describeForget: () => Promise.reject(new Error('the shed is locked')),
    },
  ]);

  await expect(
    rendered.findByText(/nixie couldn't check what this run wrote/u),
  ).resolves.toBeInTheDocument();
});

test('it hands the private words that you opened to the forget, reads them once, and takes them back once you hide them', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.result', {
    result: { kind: 'failed', actionID: 'action-1', reason: 'it is private', isPrivate: true },
    input: { kind: 'private' },
    card: null,
  });

  const rendered = await ctx.openForget([
    {
      name: 'shed',
      describeForget: async (subject, read) => {
        const words = await read('kernel.result', { actionID: subject.id });

        return { lines: [{ sentence: `The words are ${words.input.kind}.`, items: [] }] };
      },
    },
  ]);

  await rendered.findByText('The words are private.');

  ctx.stub.updateValue('kernel.result', {
    result: { kind: 'done', actionID: 'action-1', value: { run: 'run-1' }, isPrivate: true },
    input: { kind: 'present', value: { program: 'a = 9' } },
    card: null,
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Show private' }));
  await rendered.findByText('The words are present.');

  const openings = ctx.stub.calls.filter(
    (call) =>
      call.operation === 'kernel.result' && JSON.stringify(call.input).includes('showPrivate'),
  );

  ctx.stub.updateValue('kernel.result', {
    result: { kind: 'failed', actionID: 'action-1', reason: 'it is private', isPrivate: true },
    input: { kind: 'private' },
    card: null,
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Hide private' }));
  await rendered.findByText('The words are private.');

  expect(openings).toBeArrayOfSize(1);
});

test.each([
  {
    name: 'waits for your approval',
    record: 'asked' as const,
    words: 'It waits for your approval. Answer it in Approvals.',
  },
  {
    name: 'still runs after you approved it',
    record: 'preparing' as const,
    words: 'This has not finished.',
  },
])('it says "$words" of an action that $name', async (row) => {
  const ctx = setupTest({ result: row.record });

  ctx.stub.updateValue('kernel.result', {
    result: {
      kind: 'asked',
      actionID: 'action-1',
      questionID: 'question-1',
      shortID: 'q1',
      reason: { text: 'the rule ask-first asks', credits: [] },
    },
    input: { kind: 'present', value: { program: 'a = 9' } },
    card: null,
  });

  const rendered = render(<ActionContents actionID="action-1" shows="input-and-result" />, {
    nixie: ctx.stub.nixie,
  });

  const result = await rendered.findByRole('region', { name: 'Result' });

  expect({
    result: result.textContent,
    records: ctx.stub.calls
      .filter((call) => call.operation === 'kernel.activity')
      .map((call) => call.input),
  }).toStrictEqual({ result: `Result${row.words}`, records: [{ actionID: 'action-1' }] });
});

test('it says that an asked action has not finished when nixie cannot say whether its card still waits', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('kernel.activity', {
    kind: 'failed',
    actionID: 'action-2',
    reason: 'the store is full',
  });

  ctx.stub.updateValue('kernel.result', {
    result: {
      kind: 'asked',
      actionID: 'action-1',
      questionID: 'question-1',
      shortID: 'q1',
      reason: { text: 'the rule ask-first asks', credits: [] },
    },
    input: { kind: 'present', value: { program: 'a = 9' } },
    card: null,
  });

  const rendered = render(<ActionContents actionID="action-1" shows="input-and-result" />, {
    nixie: ctx.stub.nixie,
  });

  const result = await rendered.findByRole('region', { name: 'Result' });

  expect(result.textContent).toBe('ResultThis has not finished.');
});
