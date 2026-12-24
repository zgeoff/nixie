import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildMockActionRecord } from '../../../system/test-utils/build-mock-action-record.ts';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { renderConversation } from '../test-utils/render-conversation.tsx';

function setupTest() {
  const stub = buildStubNixie({
    'conversation.read': [],
    'conversation.stop': { stopped: [] },
    'agent.turns': [],
    'kernel.actors': [],
    'kernel.questions': [],
    'agent.transcript': [],
  });

  return {
    stub,
    page: renderConversation(stub),
    user: userEvent.setup(),

    // Leaves mail in the conversation's queue from the next read on.
    queueMail: (names: readonly string[]) => {
      stub.updateValue('kernel.activity', {
        records: names.map((name) =>
          buildMockActionRecord({
            id: `action-${name}`,
            atMs: 1_799_999_999_000,
            summary: { sentence: `Mail ${name}`, fields: [] },
            result: 'sending',
            sends: [{ sendID: `send-${name}`, outcome: 'pending', state: 'queued', sources: [] }],
          }),
        ),
        nextAfterSeq: 1,
        nextBeforeSeq: null,
        hasMore: false,
        isStoppedEarly: false,
      });
    },
    readStops: () =>
      stub.calls.filter((call) => call.operation === 'conversation.stop').map((call) => call.input),
  };
}

test('it calls off the mail in the queue, and once the turn ends what came in between', async () => {
  const ctx = setupTest();

  await ctx.page.rendered.findByLabelText('Message');

  ctx.page.open();
  ctx.page.preview({ kind: 'turn-started', threadID: 'conversation', turnID: 'turn-1' });
  ctx.queueMail(['Sam']);

  const stop = await ctx.page.rendered.findByRole('button', { name: 'Stop' });

  await ctx.user.click(stop);

  await waitFor(() => {
    expect(ctx.readStops()).toHaveLength(1);
  });

  ctx.queueMail(['Robin']);

  ctx.page.preview({
    kind: 'turn-ended',
    threadID: 'conversation',
    turnID: 'turn-1',
    outcome: 'interrupted',
  });

  await waitFor(() => {
    expect(ctx.readStops()).toStrictEqual([
      { sends: [{ actionID: 'action-Sam', sendID: 'send-Sam', sentence: 'Mail Sam' }] },
      { sends: [{ actionID: 'action-Robin', sendID: 'send-Robin', sentence: 'Mail Robin' }] },
    ]);
  });
});

test('it stops the turn even when the queue does not load, and says that mail may still go', async () => {
  const ctx = setupTest();

  await ctx.page.rendered.findByLabelText('Message');

  ctx.page.open();
  ctx.page.preview({ kind: 'turn-started', threadID: 'conversation', turnID: 'turn-1' });

  const stop = await ctx.page.rendered.findByRole('button', { name: 'Stop' });

  await ctx.user.click(stop);

  await waitFor(() => {
    expect(ctx.readStops()).toStrictEqual([{ sends: [] }]);
  });

  ctx.page.preview({
    kind: 'turn-ended',
    threadID: 'conversation',
    turnID: 'turn-1',
    outcome: 'interrupted',
  });

  const notice = await ctx.page.rendered.findByText(/mail that it had queued may still go/u);

  expect(notice).toHaveRole('alert');
});
