import { expect, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { isRecord } from '@zgeoff/std';
import { buildMockWireEvent } from '../../system/test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { buildMockMessage } from './test-utils/build-mock-message.ts';
import { renderConversation } from './test-utils/render-conversation.tsx';

// A conversation of 250 messages, Row 1 to Row 250, which nixie answers in pages of 100.
function setupTest() {
  const rows = Array.from({ length: 250 }, (_, index) =>
    buildMockMessage({
      messageID: `msg-${index + 1}`,
      atMs: 1_800_000_000_000 + index,
      text: `Row ${index + 1}`,
    }),
  );

  const stub = buildStubNixie({
    'conversation.read': [],
    'agent.transcript': [],
    'agent.turns': [],
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const listEarlierReads = () =>
    stub.calls
      .filter((call) => call.operation === 'conversation.read')
      .map((call) => (isRecord(call.input) ? call.input['beforeMessageID'] : undefined))
      .filter((messageID) => messageID !== undefined);

  const pickPage = (input: unknown) => {
    const before = isRecord(input) ? input['beforeMessageID'] : undefined;
    const found = rows.findIndex((row) => row.messageID === before);
    const end = found === -1 ? rows.length : found;

    return rows.slice(Math.max(end - 100, 0), end);
  };

  return {
    stub,
    listEarlierReads,
    user: userEvent.setup(),
    answerPages: () => {
      stub.release('conversation.read');
      stub.updateValueByInput('conversation.read', pickPage);
    },

    // Answers the newest page, and holds the page before it until the test settles the first gate.
    holdEarlierPage: () => {
      const gates: PromiseWithResolvers<void>[] = [];

      stub.updateValueByInput('conversation.read', (input) => {
        gates.push(stub.hold('conversation.read'));

        return pickPage(input);
      });

      return gates;
    },
  };
}

test('it says that no message is there yet, and where to write one', async () => {
  const ctx = setupTest();
  const page = renderConversation(ctx.stub);

  const line = await page.rendered.findByText('No messages yet. Write to nixie below.');

  expect(line).toBeVisible();
});

test('it lets you write while the conversation still loads', async () => {
  const ctx = setupTest();

  ctx.stub.hold('conversation.read');

  const page = renderConversation(ctx.stub);

  await page.rendered.findByText('Loading the conversation…');
  await ctx.user.type(page.rendered.getByLabelText('Message'), 'Is the shed locked?');

  expect(page.rendered.getByLabelText('Message')).toHaveValue('Is the shed locked?');
});

test('it loads the conversation on a press once it did not load', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('conversation.read', { kind: 'invalid', issues: [] });

  const page = renderConversation(ctx.stub);

  const alert = await page.rendered.findByText(/^The conversation did not load\./u);

  ctx.answerPages();

  await ctx.user.click(within(alert).getByRole('button', { name: 'Load it again' }));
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

  await ctx.user.click(within(alert).getByRole('button', { name: 'Load them again' }));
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
  const said = buildMockMessage({ text: 'The key is under the blue pot.' });

  ctx.stub.updateValue('conversation.read', [said]);

  const page = renderConversation(ctx.stub);

  await page.rendered.findByText('The key is under the blue pot.');

  const away = page.rendered.getByRole('button', { name: 'Another page' });

  await ctx.user.click(away);

  ctx.stub.updateValue('conversation.read', [
    { messageID: said.messageID, atMs: said.atMs, author: said.author, state: 'forgotten' },
  ]);

  const gate = ctx.stub.hold('conversation.read');

  await ctx.user.click(away);

  const whileReading = page.rendered.queryByText('The key is under the blue pot.');

  gate.resolve();

  await page.rendered.findByText('— forgotten');

  const onceRead = page.rendered.queryByText('The key is under the blue pot.');

  expect({ whileReading, onceRead }).toStrictEqual({ whileReading: null, onceRead: null });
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
  page.preview({ kind: 'text-delta', threadID: 'conversation', turnID: 'turn-1', text: 'The ' });
  page.preview({ kind: 'text-delta', threadID: 'conversation', turnID: 'turn-1', text: 'ferns' });

  const writing = await page.rendered.findByRole('listitem', { name: 'nixie is writing' });

  await waitFor(() => {
    expect(writing).toHaveTextContent(/^nixie\s?The ferns$/u);
  });

  ctx.stub.updateValue('conversation.read', [
    buildMockMessage({
      author: { kind: 'actor', actorID: 'actor-assistant' },
      text: 'The ferns are dry.',
    }),
  ]);

  page.tell(buildMockWireEvent({ eventKind: 'threads.said', clear: { threadID: 'conversation' } }));

  await page.rendered.findByText('The ferns are dry.');

  expect(writing).not.toBeInTheDocument();
});
