import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import type { ActionRecord } from '../activity/types.ts';
import { burstQuietMs } from '../live/create-burst-gatherer.ts';
import { LiveProvider } from '../live/live-provider.tsx';
import { buildLiveStreams } from '../test-utils/build-live-streams.ts';
import { buildMockActionRecord } from '../test-utils/build-mock-action-record.ts';
import { buildMockQuestion } from '../test-utils/build-mock-question.ts';
import { buildMockWireEvent } from '../test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../test-utils/build-stub-timer.ts';
import { renderWithRouter } from '../test-utils/render-with-router.tsx';
import { CardOutcomeText } from './card-outcome-text.tsx';
import type { AnsweredResult } from './types.ts';

function setupTest() {
  const streams = buildLiveStreams();
  const timer = buildStubTimer();
  const stub = buildStubNixie({ 'kernel.actors': [] });

  return {
    stub,
    streams,
    timer,
    nixie: {
      ...stub.nixie,
      client: { ...stub.nixie.client, follow: streams.clientFollow },
      startTimer: timer.startTimer,
    },

    // what nixie answers of the action from now on
    updateAction: (
      result: AnsweredResult,
      recorded: ActionRecord['result'],
      sends: ActionRecord['sends'],
    ) => {
      stub.updateValue('kernel.result', { result, input: { kind: 'forgotten' } });

      stub.updateValue('kernel.activity', {
        records: [buildMockActionRecord({ result: recorded, sends })],
        nextAfterSeq: 1,
        nextBeforeSeq: null,
        hasMore: false,
        isStoppedEarly: false,
      });
    },
    pushEvent: (eventKind: string) => {
      streams.opened.at(-1)?.push({
        kind: 'event',
        event: buildMockWireEvent({
          subject: { type: 'kernel.action', id: 'subject-1' },
          eventKind,
        }),
      });
    },
    countReads: () => stub.calls.filter((call) => call.operation !== 'kernel.actors').length,
  };
}

test('it says that the send is under way through each new try, then that it went', async () => {
  const ctx = setupTest();

  ctx.updateAction({ kind: 'sending', actionID: 'action-1', sendID: 'send-1' }, 'sending', [
    { sendID: 'send-1', outcome: 'pending', state: 'queued', sources: [] },
  ]);

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <CardOutcomeText
        actionID="action-1"
        isForgotten={false}
        outcome={{
          kind: 'answered',
          choice: 'approve',
          answer: {
            kind: 'answered',
            result: { kind: 'sending', actionID: 'action-1', sendID: 'send-1' },
          },
        }}
        questionID="question-1"
      />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  await waitFor(() => {
    expect(ctx.countReads()).toBe(2);
  });

  ctx.pushEvent('kernel.send-retry-scheduled');

  // the record is read again, which holds the new try
  await waitFor(() => {
    ctx.timer.advance(1000);

    expect(ctx.countReads()).toBe(3);
  });

  const between = rendered.getByRole('status').textContent;

  ctx.updateAction(
    {
      kind: 'sent',
      actionID: 'action-1',
      outcome: { kind: 'done', sent: null, confirmedBy: null },
    },
    'sent',
    [{ sendID: 'send-1', outcome: 'done', sources: [] }],
  );

  ctx.pushEvent('kernel.action-settled');

  await rendered.findByText('Approved. nixie sent it.');

  expect(between).toBe('Approved. nixie is sending it.');
});

test('it says that a pause holds the send, and that nixie is sending it once the pause ends', async () => {
  const ctx = setupTest();
  const sends = [{ sendID: 'send-1', outcome: 'pending', state: 'queued', sources: [] }] as const;

  ctx.updateAction({ kind: 'sending', actionID: 'action-1', sendID: 'send-1' }, 'sending', sends);

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <CardOutcomeText
        actionID="action-1"
        isForgotten={false}
        outcome={{
          kind: 'answered',
          choice: 'approve',
          answer: {
            kind: 'answered',
            result: { kind: 'sending', actionID: 'action-1', sendID: 'send-1' },
          },
        }}
        questionID="question-1"
      />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  await waitFor(() => {
    expect(ctx.countReads()).toBe(2);
  });

  ctx.updateAction(
    {
      kind: 'sending',
      actionID: 'action-1',
      sendID: 'send-1',
      heldBy: [{ subject: { type: 'kernel.everything', id: 'all' }, reason: 'paused', sinceMs: 1 }],
    },
    'sending',
    sends,
  );

  ctx.pushEvent('kernel.held');

  const held = await rendered.findByText('Approved. nixie sends it once the hold ends.');

  ctx.updateAction({ kind: 'sending', actionID: 'action-1', sendID: 'send-1' }, 'sending', sends);
  ctx.pushEvent('kernel.released');

  await waitFor(() => {
    expect(held).toHaveTextContent('Approved. nixie is sending it.');
  });
});

test('it shows an end that came while the live connection was cut', async () => {
  const ctx = setupTest();

  ctx.updateAction({ kind: 'sending', actionID: 'action-1', sendID: 'send-1' }, 'sending', [
    { sendID: 'send-1', outcome: 'pending', state: 'attempting', sources: [] },
  ]);

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <CardOutcomeText
        actionID="action-1"
        isForgotten={false}
        outcome={{
          kind: 'answered',
          choice: 'approve',
          answer: {
            kind: 'answered',
            result: { kind: 'sending', actionID: 'action-1', sendID: 'send-1' },
          },
        }}
        questionID="question-1"
      />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  await waitFor(() => {
    expect(ctx.countReads()).toBe(2);
  });

  ctx.streams.opened[0]?.fail(new Error('the connection dropped'));

  ctx.updateAction(
    { kind: 'sent', actionID: 'action-1', outcome: { kind: 'unknown', attempts: 1 } },
    'sent',
    [{ sendID: 'send-1', outcome: 'unknown', sources: [] }],
  );

  await waitFor(() => {
    ctx.timer.advance(1000);

    expect(ctx.streams.opened).toHaveLength(2);
  });

  ctx.streams.opened[1]?.push({ kind: 'opened', headSeq: 9, feedID: 'feed-2' });

  await expect(
    rendered.findByText(
      'Approved. Whether it went through is unknown. Check before you try it again.',
    ),
  ).resolves.toBeInTheDocument();
});

test('it says that a send went through, though its result is gone', async () => {
  const ctx = setupTest();

  ctx.updateAction(
    {
      kind: 'failed',
      actionID: 'action-1',
      reason: 'the result of this action expired',
    },
    'sent',
    [{ sendID: 'send-1', outcome: 'done', sources: [] }],
  );

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <CardOutcomeText
        actionID="action-1"
        isForgotten={false}
        outcome={{
          kind: 'answered',
          choice: 'approve',
          answer: {
            kind: 'answered',
            result: { kind: 'sending', actionID: 'action-1', sendID: 'send-1' },
          },
        }}
        questionID="question-1"
      />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  await expect(rendered.findByText('Approved. nixie sent it.')).resolves.toBeInTheDocument();
});

test('it takes the reason of a failed send off the card once you forget the action', async () => {
  const ctx = setupTest();
  const sends = [{ sendID: 'send-1', outcome: 'failed', sources: [] }] as const;

  ctx.updateAction(
    {
      kind: 'sent',
      actionID: 'action-1',
      outcome: { kind: 'failed', reason: 'the seed shop has no beans' },
    },
    'sent',
    sends,
  );

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <CardOutcomeText
        actionID="action-1"
        isForgotten={false}
        outcome={{
          kind: 'answered',
          choice: 'approve',
          answer: {
            kind: 'answered',
            result: { kind: 'sending', actionID: 'action-1', sendID: 'send-1' },
          },
        }}
        questionID="question-1"
      />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  const status = await rendered.findByText(/the seed shop has no beans/u);

  ctx.updateAction(
    {
      kind: 'failed',
      actionID: 'action-1',
      reason: 'the record of this action was forgotten',
    },
    'sent',
    sends,
  );

  ctx.pushEvent('events.erased');

  await waitFor(() => {
    expect(status).toHaveTextContent('Approved, but sending it failed: no reason given.');
  });

  ctx.timer.advance(burstQuietMs);

  await waitFor(() => {
    expect(status).toHaveTextContent(
      'Approved, but sending it failed: the record of this action was forgotten.',
    );
  });
});

test('it leaves the reason of a followed send off a card whose words were forgotten', async () => {
  const ctx = setupTest();

  ctx.updateAction(
    {
      kind: 'sent',
      actionID: 'action-1',
      outcome: { kind: 'failed', reason: 'the seed shop has no beans' },
    },
    'sent',
    [{ sendID: 'send-1', outcome: 'failed', sources: [] }],
  );

  const rendered = renderWithRouter(
    <CardOutcomeText
      actionID="action-1"
      isForgotten={true}
      outcome={{
        kind: 'answered',
        choice: 'approve',
        answer: {
          kind: 'answered',
          result: { kind: 'sending', actionID: 'action-1', sendID: 'send-1' },
        },
      }}
      questionID="question-1"
    />,
    { nixie: ctx.nixie },
  );

  await waitFor(() => {
    expect(rendered.getByRole('status')).toHaveTextContent(
      'Approved, but sending it failed: no reason given.',
    );
  });
});

test.each([
  { outcome: { kind: 'gone' }, isForgotten: false, reason: 'the seed shop has no beans' },
  { outcome: { kind: 'gone' }, isForgotten: true, reason: 'no reason given' },
  { outcome: { kind: 'unknown' }, isForgotten: true, reason: 'no reason given' },
  {
    outcome: { kind: 'released', choice: 'approve' },
    isForgotten: true,
    reason: 'no reason given',
  },
] as const)('it shows how a send ended without quoting forgotten words %j', async (row) => {
  const reads = row.outcome.kind === 'released' ? 2 : 3;
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({
      state: {
        kind: 'answered',
        byActorID: 'actor-you',
        choice: 'approve',
        atMs: 1_800_000_000_500,
        presence: null,
        answeredFrom: null,
      },
    }),
  ]);

  ctx.updateAction(
    {
      kind: 'sent',
      actionID: 'action-1',
      outcome: { kind: 'failed', reason: 'the seed shop has no beans' },
    },
    'sent',
    [{ sendID: 'send-1', outcome: 'failed', sources: [] }],
  );

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <CardOutcomeText
        actionID="action-1"
        isForgotten={row.isForgotten}
        outcome={row.outcome}
        questionID="question-1"
      />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  await waitFor(() => {
    expect(ctx.countReads()).toBe(reads);
  });

  expect(rendered.getByRole('status')).toHaveTextContent(
    `${row.outcome.kind === 'gone' ? 'It was already answered. ' : ''}Approved, but sending it failed: ${row.reason}.`,
  );
});

test('it says how a send ended whose approval waited for a pause', async () => {
  const ctx = setupTest();

  ctx.updateAction(
    { kind: 'sent', actionID: 'action-1', outcome: { kind: 'abandoned', by: 'stop' } },
    'sent',
    [{ sendID: 'send-1', outcome: 'abandoned', sources: [] }],
  );

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <CardOutcomeText
        actionID="action-1"
        isForgotten={false}
        outcome={{ kind: 'released', choice: 'approve' }}
        questionID="question-1"
      />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  await expect(
    rendered.findByText('Approved, but nixie will not try to send it again.'),
  ).resolves.toBeInTheDocument();
});

test('it keeps the words of an action that ran at once in another browser', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({
      state: {
        kind: 'answered',
        byActorID: 'actor-you',
        choice: 'approve',
        atMs: 1_800_000_000_500,
        presence: null,
        answeredFrom: null,
      },
    }),
  ]);

  ctx.updateAction({ kind: 'done', actionID: 'action-1', value: null }, 'done', []);

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <CardOutcomeText
        actionID="action-1"
        isForgotten={false}
        outcome={{ kind: 'gone' }}
        questionID="question-1"
      />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  await waitFor(() => {
    expect(ctx.stub.calls.map((call) => call.operation)).toContain('kernel.activity');
  });

  await expect(rendered.findByText(/already answered/u)).resolves.toHaveTextContent(
    'It was already answered: approved. See Activity for how it ended.',
  );
});

test('it reads nothing for an action that ran at once', async () => {
  const ctx = setupTest();

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <CardOutcomeText
        actionID="action-1"
        isForgotten={false}
        outcome={{
          kind: 'answered',
          choice: 'approve',
          answer: {
            kind: 'answered',
            result: { kind: 'done', actionID: 'action-1', value: null },
          },
        }}
        questionID="question-1"
      />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  await expect(rendered.findByText('Approved. nixie ran it.')).resolves.toBeInTheDocument();

  expect(ctx.countReads()).toBe(0);
});

test('it says that a pause holds a send whose next try nixie plans during the pause', async () => {
  const ctx = setupTest();
  const sends = [{ sendID: 'send-1', outcome: 'pending', state: 'queued', sources: [] }] as const;

  ctx.updateAction({ kind: 'sending', actionID: 'action-1', sendID: 'send-1' }, 'sending', sends);

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <CardOutcomeText
        actionID="action-1"
        isForgotten={false}
        outcome={{
          kind: 'answered',
          choice: 'approve',
          answer: {
            kind: 'answered',
            result: { kind: 'sending', actionID: 'action-1', sendID: 'send-1' },
          },
        }}
        questionID="question-1"
      />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  await waitFor(() => {
    expect(ctx.countReads()).toBe(2);
  });

  ctx.updateAction(
    {
      kind: 'sending',
      actionID: 'action-1',
      sendID: 'send-1',
      heldBy: [{ subject: { type: 'kernel.everything', id: 'all' }, reason: 'paused', sinceMs: 1 }],
    },
    'sending',
    sends,
  );

  ctx.pushEvent('kernel.send-retry-scheduled');

  await expect(
    rendered.findByText('Approved. nixie sends it once the hold ends.'),
  ).resolves.toBeInTheDocument();
});

test('it says how a send ended when the reply to your approval was lost', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({
      state: {
        kind: 'answered',
        byActorID: 'actor-you',
        choice: 'approve',
        atMs: 1_800_000_000_500,
        presence: null,
        answeredFrom: null,
      },
    }),
  ]);

  ctx.updateAction(
    {
      kind: 'sent',
      actionID: 'action-1',
      outcome: { kind: 'done', sent: null, confirmedBy: null },
    },
    'sent',
    [{ sendID: 'send-1', outcome: 'done', sources: [] }],
  );

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <CardOutcomeText
        actionID="action-1"
        isForgotten={false}
        outcome={{ kind: 'unknown' }}
        questionID="question-1"
      />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  await expect(rendered.findByText('Approved. nixie sent it.')).resolves.toBeInTheDocument();
});

test('it takes the reason off a card that you approved after another browser did, once you forget the action', async () => {
  const ctx = setupTest();
  const sends = [{ sendID: 'send-1', outcome: 'failed', sources: [] }] as const;

  ctx.updateAction(
    {
      kind: 'sent',
      actionID: 'action-1',
      outcome: { kind: 'failed', reason: 'the seed shop has no beans' },
    },
    'sent',
    sends,
  );

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <CardOutcomeText
        actionID="action-1"
        isForgotten={false}
        outcome={{
          kind: 'answered',
          choice: 'approve',
          answer: {
            kind: 'closed',
            state: {
              kind: 'answered',
              byActorID: 'actor-you',
              choice: 'approve',
              atMs: 1_800_000_000_500,
              presence: null,
              answeredFrom: null,
            },
            result: {
              kind: 'sent',
              actionID: 'action-1',
              outcome: { kind: 'failed', reason: 'the seed shop has no beans' },
            },
          },
        }}
        questionID="question-1"
      />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  const status = await rendered.findByText(/the seed shop has no beans/u);

  await waitFor(() => {
    expect(ctx.countReads()).toBe(2);
  });

  ctx.pushEvent('events.erased');

  await waitFor(() => {
    expect(status).toHaveTextContent(
      'It was already answered. Approved, but sending it failed: no reason given.',
    );
  });
});

test('it says that the send went from the record, when the result does not load again', async () => {
  const ctx = setupTest();

  ctx.updateAction({ kind: 'sending', actionID: 'action-1', sendID: 'send-1' }, 'sending', [
    { sendID: 'send-1', outcome: 'pending', state: 'queued', sources: [] },
  ]);

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <CardOutcomeText
        actionID="action-1"
        isForgotten={false}
        outcome={{
          kind: 'answered',
          choice: 'approve',
          answer: {
            kind: 'answered',
            result: { kind: 'sending', actionID: 'action-1', sendID: 'send-1' },
          },
        }}
        questionID="question-1"
      />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  await waitFor(() => {
    expect(ctx.countReads()).toBe(2);
  });

  ctx.updateAction({ kind: 'sending', actionID: 'action-1', sendID: 'send-1' }, 'sent', [
    { sendID: 'send-1', outcome: 'done', sources: [] },
  ]);

  ctx.stub.updateResult('kernel.result', { kind: 'unreachable', operation: 'kernel.result' });
  ctx.pushEvent('kernel.action-settled');

  await waitFor(() => {
    ctx.timer.advance(1000);

    expect(rendered.getByRole('status')).toHaveTextContent('Approved. nixie sent it.');
  });
});

test('it says from the record that an unknown send went, when the result does not load again', async () => {
  const ctx = setupTest();

  ctx.updateAction(
    { kind: 'sent', actionID: 'action-1', outcome: { kind: 'unknown', attempts: 1 } },
    'sent',
    [{ sendID: 'send-1', outcome: 'unknown', sources: [] }],
  );

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <CardOutcomeText
        actionID="action-1"
        isForgotten={false}
        outcome={{
          kind: 'answered',
          choice: 'approve',
          answer: {
            kind: 'answered',
            result: { kind: 'sending', actionID: 'action-1', sendID: 'send-1' },
          },
        }}
        questionID="question-1"
      />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  await waitFor(() => {
    expect(ctx.countReads()).toBe(2);
  });

  ctx.updateAction({ kind: 'sending', actionID: 'action-1', sendID: 'send-1' }, 'sent', [
    { sendID: 'send-1', outcome: 'done', sources: [] },
  ]);

  ctx.stub.updateResult('kernel.result', { kind: 'unreachable', operation: 'kernel.result' });
  ctx.pushEvent('kernel.action-settled');

  await waitFor(() => {
    ctx.timer.advance(1000);

    expect(rendered.getByRole('status')).toHaveTextContent('Approved. nixie sent it.');
  });
});

test('it reads nothing on other events once the send ended', async () => {
  const ctx = setupTest();

  ctx.updateAction(
    {
      kind: 'sent',
      actionID: 'action-1',
      outcome: { kind: 'done', sent: null, confirmedBy: null },
    },
    'sent',
    [{ sendID: 'send-1', outcome: 'done', sources: [] }],
  );

  const rendered = renderWithRouter(
    <LiveProvider onRefused={() => {}}>
      <CardOutcomeText
        actionID="action-1"
        isForgotten={false}
        outcome={{
          kind: 'answered',
          choice: 'approve',
          answer: {
            kind: 'answered',
            result: { kind: 'sending', actionID: 'action-1', sendID: 'send-1' },
          },
        }}
        questionID="question-1"
      />
    </LiveProvider>,
    { nixie: ctx.nixie },
  );

  await rendered.findByText('Approved. nixie sent it.');

  await waitFor(() => {
    expect(ctx.countReads()).toBe(2);
  });

  ctx.pushEvent('garden.watered');

  // the batch that the event begins is the one timer beside the stream's own
  const pending = ctx.timer.countPending();

  await waitFor(() => {
    expect(ctx.timer.countPending()).toBeGreaterThan(pending);
  });

  ctx.timer.advance(1000);

  // the result is read again on an end, so a read of the record would have come first
  ctx.pushEvent('kernel.action-settled');

  await waitFor(() => {
    expect(ctx.countReads()).toBeGreaterThan(2);
  });

  expect(ctx.stub.calls.filter((call) => call.operation === 'kernel.activity')).toHaveLength(1);
});
