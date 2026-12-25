import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { burstQuietMs } from '../live/create-burst-gatherer.ts';
import { LiveProvider } from '../live/live-provider.tsx';
import { buildLiveStreams } from '../test-utils/build-live-streams.ts';
import { buildMockActionRecord } from '../test-utils/build-mock-action-record.ts';
import { buildMockWireEvent } from '../test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../test-utils/build-stub-timer.ts';
import { renderWithRouter } from '../test-utils/render-with-router.tsx';
import { pickField } from '../utils/pick-field.ts';
import { ActivityPage } from './activity-page.tsx';
import type { ActionRecord } from './types.ts';

function setupTest() {
  const streams = buildLiveStreams();
  const timer = buildStubTimer();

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
    timer,

    // The page of one program, which stands as its record says.
    buildPage: (result: 'asked' | 'preparing') => ({
      records: [
        buildMockActionRecord({
          id: 'action-1',
          summary: { sentence: 'Run a program', fields: [] },
          result,
        }),
      ],
      nextAfterSeq: 1,
      nextBeforeSeq: null,
      hasMore: false,
      isStoppedEarly: false,
    }),

    updateLists: (open: readonly ActionRecord[], settled: readonly ActionRecord[]) => {
      stub.updateValueByInput('kernel.activity', (input) => {
        const records = pickField(input, 'state') === 'open' ? open : settled;

        return {
          records,
          nextAfterSeq: 1,
          nextBeforeSeq: null,
          hasMore: false,
          isStoppedEarly: false,
        };
      });
    },
    nixie: {
      ...stub.nixie,
      client: { ...stub.nixie.client, follow: streams.clientFollow },
      startTimer: timer.startTimer,
    },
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

  const rendered = renderWithRouter(<ActivityPage />, { nixie: stub.nixie });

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

  const rendered = renderWithRouter(<ActivityPage />, {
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

test('it offers no forget on an open row', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<ActivityPage />, { nixie: ctx.nixie });

  const row = await rendered.findByRole('button', { name: /^Run a program/u });

  await ctx.user.click(row);
  await rendered.findByRole('region', { name: 'Result' });

  expect(rendered.queryByRole('button', { name: 'Forget' })).toBeNull();
});

test('it reads what an action was given and returned only once you open its row, and shows it as text', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<ActivityPage />, { nixie: ctx.nixie });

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
  const rendered = renderWithRouter(<ActivityPage />, { nixie: ctx.nixie });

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
      <ActivityPage />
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

  await rendered.findByText('Loading…');

  ctx.timer.advance(burstQuietMs);

  await rendered.findByText('This was forgotten.');

  expect(rendered.getByRole('region', { name: 'Result' })).toHaveTextContent(
    'ResultThe result of this action was forgotten.',
  );
});

test('it hides what an open row held as soon as something is forgotten, while it reads the row again', async () => {
  const ctx = setupTest();

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <ActivityPage />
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
      <ActivityPage />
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
      <ActivityPage />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  const row = await rendered.findByRole('button', { name: /^Run a program/u });

  await ctx.user.click(row);
  await rendered.findByText('nine', { exact: false });

  const failing = ctx.stub.hold('kernel.result');

  ctx.pushEvent('events.erased');

  await rendered.findByText('Loading…');

  ctx.timer.advance(burstQuietMs);
  failing.reject(new Error('the connection dropped'));

  await rendered.findByRole('alert');

  expect(rendered.queryByText('nine', { exact: false })).not.toBeInTheDocument();
});

test('it reads an open row again when an action ends, and never after its own read', async () => {
  const ctx = setupTest();

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <ActivityPage />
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

test('it says that an open row has not finished once you approve it', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.activity', ctx.buildPage('asked'));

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

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <ActivityPage />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  const row = await rendered.findByRole('button', { name: /^Run a program/u });

  await ctx.user.click(row);
  await rendered.findByText('It waits for your approval. Answer it in Approvals.');

  ctx.stub.updateValue('kernel.activity', ctx.buildPage('preparing'));
  ctx.pushEvent('kernel.question-answered');

  await waitFor(() => {
    ctx.timer.advance(1000);

    expect(rendered.getByRole('region', { name: 'Result' })).toHaveTextContent(
      'ResultThis has not finished.',
    );
  });
});

test('it asks again whether a card waits each time you open a row', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.activity', ctx.buildPage('asked'));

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

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <ActivityPage />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  const row = await rendered.findByRole('button', { name: /^Run a program/u });

  await ctx.user.click(row);
  await rendered.findByText('It waits for your approval. Answer it in Approvals.');
  await ctx.user.click(row);

  const before = ctx.stub.calls.length;
  const answer = ctx.stub.hold('kernel.activity');

  await ctx.user.click(row);

  // The result of the action, and its record.
  await waitFor(() => {
    expect(ctx.stub.calls).toHaveLength(before + 2);
  });

  const whileAsking = rendered.queryByText('It waits for your approval.', { exact: false });

  answer.resolve();

  await rendered.findByText('It waits for your approval. Answer it in Approvals.');

  expect(whileAsking).toBeNull();
});

test('it hides an open row at each erase of a burst, and reads it once after the last', async () => {
  const ctx = setupTest();

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <ActivityPage />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  const row = await rendered.findByRole('button', { name: /^Run a program/u });

  await ctx.user.click(row);
  await rendered.findByText('nine', { exact: false });

  const before = ctx.countReads();

  for (let count = 0; count < 20; count += 1) {
    ctx.pushEvent('events.erased');
  }

  await rendered.findByText('Loading…');

  const duringBurst = ctx.countReads() - before;

  ctx.timer.advance(burstQuietMs);

  await rendered.findByText('nine', { exact: false });

  expect({ duringBurst, reads: ctx.countReads() - before }).toStrictEqual({
    duringBurst: 0,
    reads: 1,
  });
});

test('it never says that nothing has happened while a card that the list lacks waits', async () => {
  const ctx = setupTest();

  ctx.updateLists([buildMockActionRecord({ result: 'asked' })], []);

  const rendered = renderWithRouter(<ActivityPage />, { nixie: ctx.nixie });

  await waitFor(() => {
    expect(rendered.queryByText('Loading the activity…')).toBeNull();
  });

  expect(rendered.queryByText('Nothing has happened yet.')).toBeNull();
});

test('it lists a program that still runs first, and once in its place when it ends', async () => {
  const ctx = setupTest();

  const running = buildMockActionRecord({
    id: 'action-2',
    operation: 'code.run',
    result: 'preparing',
  });

  const watered = buildMockActionRecord({ id: 'action-1', operation: 'garden.water' });

  ctx.updateLists([running], [watered]);

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <ActivityPage />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  const program = await rendered.findByRole('button', { name: 'code.run → preparing' });

  await rendered.findByRole('button', { name: 'garden.water → done' });

  const whileRunning = rendered.getAllByRole('button').map((button) => button.textContent);

  ctx.updateLists([], [{ ...running, result: 'done' }, watered]);
  ctx.pushEvent('kernel.action-settled');

  await waitFor(() => {
    ctx.timer.advance(1000);

    expect(program.textContent).toBe('code.run → done');
  });

  expect({
    whileRunning,
    onceEnded: rendered.getAllByRole('button').map((button) => button.textContent),
  }).toStrictEqual({
    whileRunning: ['code.run → preparing', 'garden.water → done'],
    onceEnded: ['code.run → done', 'garden.water → done'],
  });
});
