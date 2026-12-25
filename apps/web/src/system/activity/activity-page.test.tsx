import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { LiveProvider } from '../live/live-provider.tsx';
import { buildLiveStreams } from '../test-utils/build-live-streams.ts';
import { buildMockActionRecord } from '../test-utils/build-mock-action-record.ts';
import { buildMockWireEvent } from '../test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../test-utils/render-with-router.tsx';
import { ActivityPage } from './activity-page.tsx';

function setupTest() {
  const streams = buildLiveStreams();

  const stub = buildStubNixie({
    'kernel.actors': [],
    'kernel.activity': {
      records: [
        buildMockActionRecord({
          id: 'action-1',
          summary: { sentence: 'Run a program', fields: [] },
        }),
      ],
      nextAfterSeq: 1,
      nextBeforeSeq: null,
      hasMore: false,
      isStoppedEarly: false,
    },
    'kernel.result': {
      result: { kind: 'done', actionID: 'action-1', value: { stdout: 'nine\nten' } },
      input: { kind: 'present', value: { program: 'a = 9\n<b>print</b>(a)' } },
      card: null,
    },
  });

  return {
    stub,
    nixie: { ...stub.nixie, client: { ...stub.nixie.client, follow: streams.clientFollow } },
    user: userEvent.setup(),
    pushEvent: (eventKind: string, clear: Readonly<Record<string, boolean>> = {}) => {
      streams.opened[0]?.push({ kind: 'event', event: buildMockWireEvent({ eventKind, clear }) });
    },
    countReads: () => stub.calls.filter((call) => call.operation === 'kernel.result').length,
  };
}

test('it lists a send that nixie gave up on, but may have sent, as maybe sent', async () => {
  const stub = buildStubNixie({
    'kernel.actors': [],
    'kernel.activity': {
      records: [
        buildMockActionRecord({
          summary: { sentence: 'Order the bulbs', fields: [] },
          result: 'sent',
          sends: [{ sendID: 'send-1', outcome: 'abandoned', mayHaveGone: true, sources: [] }],
        }),
      ],
      nextAfterSeq: 1,
      nextBeforeSeq: null,
      hasMore: false,
      isStoppedEarly: false,
    },
  });

  const rendered = renderWithRouter(<ActivityPage actionID={null} />, { nixie: stub.nixie });

  const row = await rendered.findByRole('listitem');

  expect(row).toHaveTextContent('Order the bulbs → may have been sent, and no more tries');
});

test('it names a rule once when the reason names it, and each cause once', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.activity', {
    records: [
      buildMockActionRecord({
        summary: { sentence: 'Water the beds', fields: [] },
        cause: [
          { type: 'garden.bed', id: 'bed-1' },
          { type: 'garden.visit', id: 'visit-1' },
        ],
        rulings: [
          {
            check: 'new',
            atMs: 1_800_000_000_000,
            phase: 'commit',
            ruling: {
              kind: 'allow',
              reason: {
                text: 'the rule allow-beds allows garden.water',
                credits: [{ item: { type: 'garden.rule', id: 'rule-1' }, version: 1 }],
              },
            },
          },
        ],
      }),
    ],
    nextAfterSeq: 1,
    nextBeforeSeq: null,
    hasMore: false,
    isStoppedEarly: false,
  });

  const rendered = renderWithRouter(<ActivityPage actionID={null} />, {
    nixie: ctx.nixie,
    modules: [
      {
        name: 'garden',
        subjects: {
          types: ['garden.bed', 'garden.visit'],
          name: () => Promise.resolve('the bed “Kale”'),
        },
      },
      {
        name: 'rules',
        subjects: {
          types: ['garden.rule'],
          name: () => Promise.resolve('the rule “allow-beds”'),
        },
      },
    ],
  });

  const cause = await rendered.findByText(/for the bed “Kale”/u);

  await waitFor(() => {
    expect(rendered.getByText(/allowed:/u)).toHaveTextContent(
      /^· allowed: the rule allow-beds allows garden\.water$/u,
    );
  });

  expect(cause).toHaveTextContent(/^· for the bed “Kale”$/u);
});

test('it reads what an action was given and returned only once you open its row, and shows it as text', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<ActivityPage actionID={null} />, { nixie: ctx.nixie });

  const row = await rendered.findByRole('button', { name: /^Run a program/u });

  const readsBefore = ctx.countReads();

  await ctx.user.click(row);

  const input = await rendered.findByRole('region', { name: 'Input' });

  const result = rendered.getByRole('region', { name: 'Result' });

  expect({
    readsBefore,
    input: input.querySelector('pre')?.textContent,
    result: result.querySelector('pre')?.textContent,
  }).toStrictEqual({
    readsBefore: 0,
    input: 'a = 9\n<b>print</b>(a)',
    result: 'nine\nten',
  });
});

test('it drops what a row held once you close it, and reads it again when you open it', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<ActivityPage actionID={null} />, { nixie: ctx.nixie });

  const row = await rendered.findByRole('button', { name: /^Run a program/u });

  await ctx.user.click(row);
  await rendered.findByText('nine', { exact: false });
  await ctx.user.click(row);

  const gate = ctx.stub.hold('kernel.result');

  await ctx.user.click(row);

  const shownWhileReading = rendered.queryByText('nine', { exact: false });

  gate.resolve();

  await rendered.findByText('nine', { exact: false });

  expect({ shownWhileReading, reads: ctx.countReads() }).toStrictEqual({
    shownWhileReading: null,
    reads: 2,
  });
});

test('it says that an open row was forgotten as soon as it is', async () => {
  const ctx = setupTest();

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <ActivityPage actionID={null} />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  const row = await rendered.findByRole('button', { name: /^Run a program/u });

  await ctx.user.click(row);
  await rendered.findByText('nine', { exact: false });

  ctx.stub.updateValue('kernel.result', {
    result: {
      kind: 'failed',
      actionID: 'action-1',
      reason: 'the result of this action was forgotten',
    },
    input: { kind: 'forgotten' },
    card: null,
  });

  ctx.pushEvent('events.erased');

  await rendered.findByText('This was forgotten.');

  expect(rendered.getByRole('region', { name: 'Result' })).toHaveTextContent(
    'ResultThe result of this action was forgotten.',
  );
});

test('it hides what an open row held as soon as something is forgotten, while it reads the row again', async () => {
  const ctx = setupTest();

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <ActivityPage actionID={null} />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  const row = await rendered.findByRole('button', { name: /^Run a program/u });

  await ctx.user.click(row);
  await rendered.findByText('nine', { exact: false });

  ctx.stub.hold('kernel.result');
  ctx.pushEvent('events.erased');

  await rendered.findByText('Loading…');

  expect(rendered.queryByText('nine', { exact: false })).not.toBeInTheDocument();
});

test('it drops what a row held when you close it while it reads the row again', async () => {
  const ctx = setupTest();

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <ActivityPage actionID={null} />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  const row = await rendered.findByRole('button', { name: /^Run a program/u });

  await ctx.user.click(row);
  await rendered.findByText('nine', { exact: false });

  const opened = ctx.countReads();

  ctx.stub.hold('kernel.result');
  ctx.pushEvent('kernel.action-settled');

  await waitFor(() => {
    expect(ctx.countReads()).toBeGreaterThan(opened);
  });

  await ctx.user.click(row);
  await ctx.user.click(row);

  expect(rendered.getByText('Loading…')).toBeInTheDocument();
  expect(rendered.queryByText('nine', { exact: false })).not.toBeInTheDocument();
});

test('it hides what an open row held when nixie fails to read it again after a forget', async () => {
  const ctx = setupTest();

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <ActivityPage actionID={null} />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  const row = await rendered.findByRole('button', { name: /^Run a program/u });

  await ctx.user.click(row);
  await rendered.findByText('nine', { exact: false });

  ctx.stub.hold('kernel.result').reject(new Error('the connection dropped'));
  ctx.pushEvent('events.erased');

  await rendered.findByRole('alert');

  expect(rendered.queryByText('nine', { exact: false })).not.toBeInTheDocument();
});

test('it reads an open row again when an action ends, and never after its own read', async () => {
  const ctx = setupTest();

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <ActivityPage actionID={null} />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  const row = await rendered.findByRole('button', { name: /^Run a program/u });

  await ctx.user.click(row);
  await rendered.findByText('nine', { exact: false });

  const opened = ctx.countReads();

  ctx.pushEvent('kernel.action-settled', { routine: true });
  ctx.pushEvent('kernel.action-settled');

  await waitFor(() => {
    expect(ctx.countReads()).toBeGreaterThan(opened);
  });

  expect(ctx.countReads()).toBe(opened + 1);
});

test('it forgets an action from its row, and drops its words with no live updates', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<ActivityPage actionID={null} />, { nixie: ctx.nixie });

  const row = await rendered.findByRole('button', { name: /^Run a program/u });

  await ctx.user.click(row);

  const forget = await rendered.findByRole('button', { name: 'Forget' });

  await ctx.user.click(forget);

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

test.each([
  {
    name: 'a tool call',
    operation: 'garden.water',
    text: 'What nixie wrote to make this call stays in its own record.',
  },
  {
    name: 'a code run',
    operation: 'code.run',
    text: "The program stays in nixie's own record, and the caption of each file it sent stays too.",
  },
])('it says what stays of $name before you forget it, ahead of what may repeat it', async (row) => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.activity', {
    records: [
      buildMockActionRecord({
        id: 'action-1',
        operation: row.operation,
        summary: { sentence: 'Run a program', fields: [] },
        cause: [{ type: 'threads.thread', id: 'conversation' }],
      }),
    ],
    nextAfterSeq: 1,
    nextBeforeSeq: null,
    hasMore: false,
    isStoppedEarly: false,
  });

  const rendered = renderWithRouter(<ActivityPage actionID={null} />, {
    nixie: ctx.nixie,
    modules: [{ name: 'shed', programOperations: ['code.run'] }],
  });

  const opener = await rendered.findByRole('button', { name: /^Run a program/u });

  await ctx.user.click(opener);

  const forget = await rendered.findByRole('button', { name: 'Forget' });

  await ctx.user.click(forget);

  const dialog = await rendered.findByRole('group', { name: 'Forget this action' });

  expect(dialog).toHaveTextContent(
    `An action that has not happened yet never will. ${row.text} Other text that repeats it stays`,
  );
});

test('it says that the files of a code run may stay when nixie cannot check them or read the action again', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.activity', {
    records: [
      buildMockActionRecord({
        id: 'action-1',
        operation: 'code.run',
        summary: { sentence: 'Run a program', fields: [] },
      }),
    ],
    nextAfterSeq: 1,
    nextBeforeSeq: null,
    hasMore: false,
    isStoppedEarly: false,
  });

  const rendered = renderWithRouter(<ActivityPage actionID={null} />, {
    nixie: ctx.nixie,
    modules: [
      {
        name: 'shed',
        programOperations: ['code.run'],
        describeForget: () => Promise.reject(new Error('the shed is locked')),
      },
    ],
  });

  const opener = await rendered.findByRole('button', { name: /^Run a program/u });

  await ctx.user.click(opener);

  ctx.stub.updateValue('kernel.activity', {
    records: [],
    nextAfterSeq: 1,
    nextBeforeSeq: null,
    hasMore: false,
    isStoppedEarly: false,
  });

  const forget = await rendered.findByRole('button', { name: 'Forget' });

  await ctx.user.click(forget);

  await expect(
    rendered.findByText(/nixie couldn't check what this run wrote/u),
  ).resolves.toBeInTheDocument();
});

test('it hands a private result that you opened to the forget, reads it once, and takes it back once you hide it', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.result', {
    result: { kind: 'failed', actionID: 'action-1', reason: 'it is private', isPrivate: true },
    input: { kind: 'private' },
    card: null,
  });

  const rendered = renderWithRouter(<ActivityPage actionID={null} />, {
    nixie: ctx.nixie,
    modules: [
      {
        name: 'shed',
        describeForget: (_subject, _read, openedPrivateResult) =>
          Promise.resolve({
            lines: [{ sentence: `Opened: ${JSON.stringify(openedPrivateResult)}`, items: [] }],
          }),
      },
    ],
  });

  const opener = await rendered.findByRole('button', { name: /^Run a program/u });

  await ctx.user.click(opener);

  const forget = await rendered.findByRole('button', { name: 'Forget' });

  await ctx.user.click(forget);
  await rendered.findByText('Opened: null');

  ctx.stub.updateValue('kernel.result', {
    result: { kind: 'done', actionID: 'action-1', value: { run: 'run-1' }, isPrivate: true },
    input: { kind: 'present', value: { program: 'a = 9' } },
    card: null,
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Show private' }));
  await rendered.findByText(/^Opened: .*"run":"run-1"/u);
  await ctx.user.click(rendered.getByRole('button', { name: 'Hide private' }));
  await rendered.findByText('Opened: null');

  // the row's own read, and the one that you pressed for
  expect(ctx.countReads()).toBe(2);
});

test('it says nothing of a call when you forget your own action', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.activity', {
    records: [
      buildMockActionRecord({
        id: 'action-1',
        actorID: 'actor-you',
        summary: { sentence: 'Run a program', fields: [] },
        cause: [{ type: 'threads.thread', id: 'conversation' }],
      }),
    ],
    nextAfterSeq: 1,
    nextBeforeSeq: null,
    hasMore: false,
    isStoppedEarly: false,
  });

  const rendered = renderWithRouter(<ActivityPage actionID={null} />, { nixie: ctx.nixie });

  const opener = await rendered.findByRole('button', { name: /^Run a program/u });

  await ctx.user.click(opener);

  const forget = await rendered.findByRole('button', { name: 'Forget' });

  await ctx.user.click(forget);

  const dialog = await rendered.findByRole('group', { name: 'Forget this action' });

  expect(dialog).toHaveTextContent('never will. Other text that repeats it stays');
});

test('it shows the one action a link names, already open, above a link to the whole list', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<ActivityPage actionID="action-1" />, { nixie: ctx.nixie });

  const result = await rendered.findByRole('region', { name: 'Result' });

  expect({
    result: result.querySelector('pre')?.textContent,
    rows: rendered.getAllByRole('listitem').length,
    asked: ctx.stub.calls
      .filter((call) => call.operation === 'kernel.activity')
      .map((call) => call.input),
    link: rendered.getByRole('link', { name: 'Show everything nixie did' }).getAttribute('href'),
  }).toStrictEqual({
    result: 'nine\nten',
    rows: 1,
    asked: [{ actionID: 'action-1' }],
    link: '/activity',
  });
});

test('it says that nixie has no record of an action that a link names', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.activity', {
    records: [],
    nextAfterSeq: 1,
    nextBeforeSeq: null,
    hasMore: false,
    isStoppedEarly: false,
  });

  const rendered = renderWithRouter(<ActivityPage actionID="action-9" />, { nixie: ctx.nixie });

  const status = await rendered.findByRole('status');

  expect({ status: status.textContent, rows: rendered.queryAllByRole('listitem') }).toStrictEqual({
    status: 'nixie has no record of this action.',
    rows: [],
  });
});
