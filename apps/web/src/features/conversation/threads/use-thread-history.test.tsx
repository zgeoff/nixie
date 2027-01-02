import { expect, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { isRecord } from '@zgeoff/std';
import { buildMockWireEvent } from '../../../system/test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { buildMockThreadMessage } from '../test-utils/build-mock-thread-message.ts';
import { buildMockThreadRead } from '../test-utils/build-mock-thread-read.ts';
import { renderConversation } from '../test-utils/render-conversation.tsx';

function setupTest() {
  const messageCount = 250;

  const pickPage = (input: unknown) => {
    const before = isRecord(input) ? input['beforeMessageID'] : undefined;
    const end = typeof before === 'string' ? Number(before.slice(4)) - 1 : messageCount;
    const start = Math.max(end - 100, 0);

    const messages = Array.from({ length: end - start }, (_, index) =>
      buildMockThreadMessage({
        messageID: `msg-${start + index + 1}`,
        atMs: 1_800_000_000_000 + start + index,
        text: `Row ${start + index + 1}`,
      }),
    );

    return buildMockThreadRead({ messages, next: start === 0 ? null : `msg-${start + 1}` });
  };

  const stub = buildStubNixie({
    'conversation.read-thread': buildMockThreadRead(),
    'agent.transcript': [],
    'agent.turns': [],
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const listEarlierReads = () =>
    stub.calls
      .filter((call) => call.operation === 'conversation.read-thread')
      .map((call) => (isRecord(call.input) ? call.input['beforeMessageID'] : undefined))
      .filter((messageID) => messageID !== undefined);

  return {
    stub,
    listEarlierReads,
    user: userEvent.setup(),
    answerPages: () => {
      stub.release('conversation.read-thread');
      stub.updateValueByInput('conversation.read-thread', pickPage);
    },

    // Answers the newest page, and holds the page before it until the test settles the first gate.
    holdEarlierPage: () => {
      const gates: PromiseWithResolvers<void>[] = [];

      stub.updateValueByInput('conversation.read-thread', (input) => {
        gates.push(stub.hold('conversation.read-thread'));

        return pickPage(input);
      });

      return gates;
    },
  };
}

test('it says that no message is there yet', async () => {
  const ctx = setupTest();
  const page = renderConversation(ctx.stub);

  const line = await page.rendered.findByText('No messages yet.');

  expect(line).toBeVisible();
});

test('it lets you write while the conversation still loads', async () => {
  const ctx = setupTest();

  ctx.stub.hold('conversation.read-thread');

  const page = renderConversation(ctx.stub);

  await page.rendered.findByText('Loading the conversation…');
  await ctx.user.type(page.rendered.getByLabelText('Message'), 'Is the shed locked?');

  expect(page.rendered.getByLabelText('Message')).toHaveValue('Is the shed locked?');
});

test('it loads the conversation on a press once it did not load', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('conversation.read-thread', { kind: 'invalid', issues: [] });

  const page = renderConversation(ctx.stub);

  const alert = await page.rendered.findByText(/^The conversation did not load\./u);

  ctx.answerPages();

  await ctx.user.click(page.rendered.getByRole('button', { name: 'Try again' }));
  await page.rendered.findByText('Row 250');

  expect(alert).not.toBeInTheDocument();
});

test('it says that earlier messages load while they are on their way', async () => {
  const ctx = setupTest();
  const gates = ctx.holdEarlierPage();
  const page = renderConversation(ctx.stub);

  await page.rendered.findByText('Loading earlier messages…');

  ctx.answerPages();
  gates.at(0)?.resolve();

  await page.rendered.findByText('Row 1');

  expect(page.rendered.queryByText('Loading earlier messages…')).toBeNull();
});

test('it asks for earlier messages no more by itself once they did not load', async () => {
  const ctx = setupTest();
  const gates = ctx.holdEarlierPage();
  const page = renderConversation(ctx.stub);

  await waitFor(() => {
    expect(ctx.listEarlierReads()).toStrictEqual(['msg-151']);
  });

  ctx.answerPages();
  gates.at(0)?.reject(new TypeError('Failed to fetch'));

  await page.rendered.findByText(/^The earlier messages did not load\./u);

  const asked = ctx.listEarlierReads();

  await ctx.user.type(page.rendered.getByLabelText('Message'), 'Still there?');

  expect(ctx.listEarlierReads()).toStrictEqual(asked);
});

test('it loads the earlier messages on a press once they did not load', async () => {
  const ctx = setupTest();
  const gates = ctx.holdEarlierPage();
  const page = renderConversation(ctx.stub);

  await waitFor(() => {
    expect(ctx.listEarlierReads()).toStrictEqual(['msg-151']);
  });

  ctx.answerPages();
  gates.at(0)?.reject(new TypeError('Failed to fetch'));

  const alert = await page.rendered.findByText(/^The earlier messages did not load\./u);

  const notice = within(alert.closest('div') ?? page.rendered.container);

  await ctx.user.click(notice.getByRole('button', { name: 'Try again' }));
  await page.rendered.findByText('Row 1');

  expect(alert).not.toBeInTheDocument();
});

test('it says so when a link names a message that is not in the conversation', async () => {
  const ctx = setupTest();

  ctx.answerPages();

  const page = renderConversation(ctx.stub, { linkedMessageID: 'msg-999' });

  await page.rendered.findByText('Row 1');

  const line = await page.rendered.findByText(
    'The message that this link names isn’t in the conversation.',
  );

  expect(line).toBeVisible();
});

test('it shows no words that you forgot on another page once you come back', async () => {
  const ctx = setupTest();
  const said = buildMockThreadMessage({ text: 'The key is under the blue pot.' });

  ctx.stub.updateValue('conversation.read-thread', buildMockThreadRead({ messages: [said] }));

  const page = renderConversation(ctx.stub);

  await page.rendered.findByText('The key is under the blue pot.');

  const away = page.rendered.getByRole('button', { name: 'Another page' });

  await ctx.user.click(away);

  ctx.stub.updateValue(
    'conversation.read-thread',
    buildMockThreadRead({
      messages: [{ ...said, text: null }],
    }),
  );

  const gate = ctx.stub.hold('conversation.read-thread');

  await ctx.user.click(away);

  const whileReading = page.rendered.queryByText('The key is under the blue pot.');

  gate.resolve();

  await page.rendered.findByText('— forgotten');

  const onceRead = page.rendered.queryByText('The key is under the blue pot.');

  expect({ whileReading, onceRead }).toStrictEqual({ whileReading: null, onceRead: null });
});

test('it keeps a sent message forgotten on return before the stream reports the forget', async () => {
  const ctx = setupTest();
  const said = buildMockThreadMessage({ text: 'Check the seedlings.' });

  ctx.stub.updateValue('conversation.send', {
    threadID: 'conversation',
    messageID: said.messageID,
    wakes: true,
    wakeLimitReached: false,
  });

  ctx.stub.updateValue('conversation.forget', { kind: 'forgotten' });

  const page = renderConversation(ctx.stub);

  const box = await page.rendered.findByLabelText('Message');

  const away = page.rendered.getByRole('button', { name: 'Another page' });

  await ctx.user.type(box, 'Check the seedlings.');
  await ctx.user.click(page.rendered.getByRole('button', { name: 'Send' }));
  await page.rendered.findByText('Sent');
  await ctx.user.click(away);

  ctx.stub.updateValue('conversation.read-thread', buildMockThreadRead({ messages: [said] }));

  await ctx.user.click(away);

  const actions = await page.rendered.findByRole('button', { name: 'Message actions' });

  await ctx.user.click(actions);

  const forget = await page.rendered.findByRole('menuitem', { name: 'Forget' });

  await ctx.user.click(forget);

  const confirm = await page.rendered.findByRole('button', { name: 'Forget for good' });

  await ctx.user.click(confirm);
  await page.rendered.findByText('— forgotten');
  await ctx.user.click(away);

  const gate = ctx.stub.hold('conversation.read-thread');

  await ctx.user.click(away);

  const shown = page.rendered.queryByText('Check the seedlings.');

  gate.resolve();

  expect(shown).toBeNull();
});

test('it keeps the words that you have not sent while you look at another page', async () => {
  const ctx = setupTest();
  const page = renderConversation(ctx.stub);

  const box = await page.rendered.findByLabelText('Message');

  await ctx.user.type(box, 'Is this blight?');

  const away = page.rendered.getByRole('button', { name: 'Another page' });

  await ctx.user.click(away);
  await ctx.user.click(away);

  const again = await page.rendered.findByLabelText('Message');

  expect(again).toHaveValue('Is this blight?');
});

test('it shows the words of a reply as nixie writes them, and the reply in their place once it is whole', async () => {
  const ctx = setupTest();
  const page = renderConversation(ctx.stub);

  await page.rendered.findByText(/^No messages yet/u);

  page.open();
  page.preview({ kind: 'turn-started', threadID: 'conversation', turnID: 'turn-1' });

  page.preview({
    kind: 'text-delta',
    threadID: 'conversation',
    turnID: 'turn-1',
    messageID: 'msg-1',
    text: 'The ',
  });

  page.preview({
    kind: 'text-delta',
    threadID: 'conversation',
    turnID: 'turn-1',
    messageID: 'msg-1',
    text: 'ferns',
  });

  const writing = await page.rendered.findByRole('listitem', { name: 'nixie is writing' });

  await waitFor(() => {
    expect(writing).toHaveTextContent(/^nixie\s?The ferns$/u);
  });

  ctx.stub.updateValue(
    'conversation.read-thread',
    buildMockThreadRead({
      messages: [
        buildMockThreadMessage({
          messageID: 'msg-1',
          atMs: 1_800_000_000_000,
          author: { kind: 'agent', agentID: 'agent-larch' },
          text: 'The ferns are dry.',
        }),
      ],
    }),
  );

  page.tell(
    buildMockWireEvent({
      eventKind: 'threads.said',
      subject: { type: 'threads.message', id: 'msg-1' },
      clear: { threadID: 'conversation' },
    }),
  );

  await page.rendered.findByText('The ferns are dry.');

  expect(writing).not.toBeInTheDocument();
});

test.each(['before', 'after'] as const)(
  'it keeps one reply without a spinner when the turn finishes %s the reply event and the read waits',
  async (order) => {
    const ctx = setupTest();
    const page = renderConversation(ctx.stub);
    const turn = { threadID: 'conversation', turnID: 'turn-1' };

    await page.rendered.findByText(/^No messages yet/u);

    page.open();
    page.preview({ kind: 'text-delta', ...turn, messageID: 'msg-2', text: 'The ferns ' });
    page.preview({ kind: 'text-delta', ...turn, messageID: 'msg-2', text: 'are dry.' });

    await page.rendered.findByRole('progressbar', { name: 'nixie is working' });
    await page.rendered.findByText('The ferns are dry.');

    const gate = ctx.stub.hold('conversation.read-thread');
    const reply = { type: 'threads.message', id: 'msg-2' };

    ctx.stub.updateValue(
      'conversation.read-thread',
      buildMockThreadRead({
        messages: [
          buildMockThreadMessage({
            messageID: reply.id,
            atMs: 1_800_000_000_000,
            author: { kind: 'agent', agentID: 'agent-larch' },
            text: 'The ferns are dry.',
          }),
        ],
      }),
    );

    const said = buildMockWireEvent({
      eventKind: 'threads.said',
      subject: reply,
      clear: { threadID: turn.threadID },
    });

    const finish = { kind: 'turn-ended', ...turn, outcome: 'finished' } as const;

    const steps = {
      before: () => {
        page.preview(finish);
        page.tell(said);
      },
      after: () => {
        page.tell(said);
        page.preview(finish);
      },
    };

    steps[order]();

    await waitFor(() => {
      expect(page.rendered.queryByRole('progressbar', { name: 'nixie is working' })).toBeNull();
    });

    expect(page.rendered.getAllByText('The ferns are dry.')).toHaveLength(1);

    gate.resolve();

    await waitFor(() => {
      expect(page.rendered.queryByLabelText('nixie is writing')).toBeNull();
    });

    expect(page.rendered.getAllByText('The ferns are dry.')).toHaveLength(1);
  },
);

test('it keeps the final words when a tool reply arrives without a tool preview', async () => {
  const ctx = setupTest();
  const page = renderConversation(ctx.stub);
  const turn = { threadID: 'conversation', turnID: 'turn-1' };
  const reply = { type: 'threads.message', id: 'msg-1' };

  await page.rendered.findByText(/^No messages yet/u);

  page.open();
  page.preview({ kind: 'text-delta', ...turn, messageID: 'msg-1', text: 'Checking.' });

  await page.rendered.findByText('Checking.');

  const gate = ctx.stub.hold('conversation.read-thread');

  ctx.stub.updateValue(
    'conversation.read-thread',
    buildMockThreadRead({
      messages: [
        buildMockThreadMessage({
          text: 'Checking.',
          author: { kind: 'agent', agentID: 'agent-larch' },
        }),
      ],
    }),
  );

  page.preview({ kind: 'text-delta', ...turn, messageID: 'msg-2', text: 'Watered.' });

  await page.rendered.findByText('Watered.');

  page.preview({ kind: 'turn-ended', ...turn, outcome: 'finished' });

  page.tell(
    buildMockWireEvent({
      eventKind: 'threads.said',
      subject: reply,
      clear: { threadID: turn.threadID },
    }),
  );

  gate.resolve();

  await waitFor(() => {
    expect(page.rendered.getAllByLabelText('nixie is writing')).toHaveLength(1);
  });

  expect(page.rendered.getAllByText('Checking.')).toHaveLength(1);
  expect(page.rendered.getByLabelText('nixie is writing')).toHaveTextContent('Watered.');

  page.tell(
    buildMockWireEvent({
      eventKind: 'agent.message',
      subject: { type: 'agent.thread', id: 'conversation' },
      clear: { turnID: turn.turnID, stop: 'tool_uses', reply },
    }),
  );

  await page.rendered.findByText('Watered.');

  expect(page.rendered.getAllByText('Checking.')).toHaveLength(1);
});

test('it replaces both saved replies once when a new preview starts for the same turn', async () => {
  const ctx = setupTest();
  const page = renderConversation(ctx.stub);
  const turn = { threadID: 'conversation', turnID: 'turn-1' };
  const author = { kind: 'agent', agentID: 'agent-larch' } as const;
  const tool = buildMockThreadMessage({ messageID: 'msg-1', text: 'Checking.', author });
  const final = buildMockThreadMessage({ messageID: 'msg-2', text: 'Watered.', author });

  await page.rendered.findByText(/^No messages yet/u);

  page.open();
  page.preview({ kind: 'text-delta', ...turn, messageID: 'msg-1', text: 'Checking.' });

  await page.rendered.findByText('Checking.');

  const gate = ctx.stub.hold('conversation.read-thread');

  ctx.stub.updateValue(
    'conversation.read-thread',
    buildMockThreadRead({ messages: [tool, final] }),
  );

  page.tell(
    buildMockWireEvent({
      eventKind: 'threads.said',
      subject: { type: 'threads.message', id: tool.messageID },
      clear: { threadID: turn.threadID },
    }),
  );

  page.preview({ kind: 'tool-use', ...turn, name: 'garden_water' });
  page.preview({ kind: 'text-delta', ...turn, messageID: 'discarded', text: 'Discarded.' });
  page.preview({ kind: 'turn-started', ...turn });
  page.preview({ kind: 'text-delta', ...turn, messageID: 'msg-2', text: 'Watered.' });
  page.preview({ kind: 'turn-ended', ...turn, outcome: 'finished' });

  page.tell(
    buildMockWireEvent({
      eventKind: 'threads.said',
      subject: { type: 'threads.message', id: final.messageID },
      clear: { threadID: turn.threadID },
    }),
  );

  page.preview({
    kind: 'text-delta',
    threadID: turn.threadID,
    turnID: 'turn-2',
    messageID: 'msg-3',
    text: 'Next.',
  });

  await page.rendered.findByText('Next.');

  expect(page.rendered.queryByText('Discarded.')).toBeNull();

  gate.resolve();

  await waitFor(() => {
    expect(page.rendered.getAllByLabelText('nixie is writing')).toHaveLength(1);
  });

  expect(page.rendered.getAllByText('Checking.')).toHaveLength(1);
  expect(page.rendered.getAllByText('Watered.')).toHaveLength(1);
  expect(page.rendered.getByLabelText('nixie is writing')).toHaveTextContent('Next.');
});

test('it replaces a finished preview when a catch-up read beats the save event', async () => {
  const ctx = setupTest();
  const page = renderConversation(ctx.stub);
  const turn = { threadID: 'conversation', turnID: 'turn-1' };

  await page.rendered.findByText(/^No messages yet/u);

  page.open();
  page.preview({ kind: 'text-delta', ...turn, messageID: 'msg-2', text: 'Watered.' });

  await page.rendered.findByText('Watered.');

  const gate = ctx.stub.hold('conversation.read-thread');

  ctx.stub.updateValue(
    'conversation.read-thread',
    buildMockThreadRead({
      messages: [
        buildMockThreadMessage({ text: 'Water the ferns.' }),
        buildMockThreadMessage({
          messageID: 'msg-2',
          atMs: 1_800_000_000_001,
          author: { kind: 'agent', agentID: 'agent-larch' },
          text: 'Watered.',
        }),
      ],
    }),
  );

  page.tell(
    buildMockWireEvent({ eventKind: 'threads.delivered', clear: { threadID: turn.threadID } }),
  );

  page.preview({ kind: 'turn-ended', ...turn, outcome: 'finished' });

  await waitFor(() => {
    expect(page.rendered.queryByRole('progressbar')).toBeNull();
  });

  expect(page.rendered.getByLabelText('nixie is writing')).toHaveTextContent('Watered.');

  gate.resolve();

  await page.rendered.findByText('Water the ferns.');

  expect(page.rendered.queryByLabelText('nixie is writing')).toBeNull();
  expect(page.rendered.getAllByText('Watered.')).toHaveLength(1);
});
