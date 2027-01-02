import { expect, mock, onTestFinished, spyOn, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import invariant from 'tiny-invariant';
import { buildMockActionRecord } from '../../../system/test-utils/build-mock-action-record.ts';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { reconnectBrowser } from '../../../system/test-utils/reconnect-browser.ts';
import { render } from '../../../system/test-utils/render.tsx';
import { buildMockTranscriptRecord } from '../test-utils/build-mock-transcript-record.ts';
import { buildMockTurn } from '../test-utils/build-mock-turn.ts';
import { collectPlacedTools } from '../turns/collect-placed-tools.ts';
import { ReplyInspector } from './reply-inspector.tsx';
import type { ReplyDetails } from './types.ts';

function setupTest() {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'kernel.result': {
      input: { kind: 'present', value: 'east' },
      result: { kind: 'done', actionID: 'action-1', value: 'damp', sources: [] },
    },
  });

  const read = mock(() => Promise.resolve(null));

  const turn = buildMockTurn({
    context: { tokens: 37, window: 200 },
    tools: [
      { name: 'check_soil', actionID: null, outcome: 'invalid' },
      { name: 'check_soil', actionID: 'action-1', outcome: 'asked' },
    ],
  });

  const record = buildMockActionRecord({ operation: 'garden.probe', result: 'done' });

  const reply: ReplyDetails = {
    messageID: 'msg-2',
    name: 'Oriole',
    inboxID: 'east',
    turn,
    shown: [],
    tools: collectPlacedTools(turn, new Map([[record.id, record]])),
  };

  const earlier = { ...reply, messageID: 'msg-1' };
  const oldest = { ...reply, messageID: 'msg-0' };
  const replies = [oldest, earlier, reply];
  const onMove = mock<(id: string) => void>();

  const build = (current: ReplyDetails) => (
    <>
      <ol aria-label="Conversation">
        <li id="message-msg-1">An earlier reply</li>
        <li id="message-msg-2">The current reply</li>
      </ol>
      <ReplyInspector
        reply={current}
        replies={replies}
        threadID="allotment"
        messages={[
          {
            messageID: 'msg-2',
            author: { kind: 'sender', sender: 'assistant' },
            atMs: 1_800_000_002_000,
            state: 'present',
            text: 'The bed is still damp.',
          },
        ]}
        revision={undefined}
        read={read}
        onClose={() => {}}
        onMove={onMove}
      />
    </>
  );

  const rendered = render(build(reply), { nixie: stub.nixie });

  return {
    user,
    stub,
    read,
    showReply: (current: ReplyDetails) => {
      rendered.rerender(build(current));
    },
    rendered,
    turn,
    onMove,
    showEarlier: () => {
      rendered.rerender(build(earlier));
    },
  };
}

test('it identifies the selected reply and counts tool calls without fetching their contents', () => {
  const ctx = setupTest();

  expect(ctx.rendered.getByText('The bed is still damp.')).toBeVisible();

  expect(ctx.rendered.getByRole('button', { name: '2 tool calls' })).toHaveAttribute(
    'aria-expanded',
    'false',
  );

  expect(ctx.rendered.getByText('37 of 200 context tokens')).toBeVisible();
  expect(ctx.rendered.queryByText('Inspect model input')).toBeNull();
  expect(ctx.rendered.queryByText('check_soil → refused its input')).toBeNull();
  expect(ctx.rendered.queryByRole('list', { name: 'Tools' })).toBeNull();
  expect(ctx.read).not.toHaveBeenCalled();
  expect(ctx.stub.calls).toStrictEqual([]);
});

test('it shows the actual tool name beside a result with a different operation name', async () => {
  const ctx = setupTest();

  await ctx.user.click(ctx.rendered.getByRole('button', { name: '2 tool calls' }));

  expect(ctx.rendered.getByText('check_soil → refused its input')).toBeVisible();

  const probe = ctx.rendered.getByRole('button', { name: 'garden.probe → done' });

  expect(probe).toBeEnabled();

  await ctx.user.click(probe);

  const result = await ctx.rendered.findByRole('region', { name: 'Result' });

  expect(result).toHaveTextContent('damp');
  expect(ctx.rendered.getByText('Tool')).toBeVisible();
  expect(ctx.rendered.getByText('check_soil')).toBeVisible();
});

test.each([
  { name: 'whole', cut: 0, wanted: 'Found the second tool' },
  {
    name: 'complete after a refused silent end',
    cut: 0,
    wanted: 'Found the second tool',
    silent: true,
  },
  { name: 'missing the first input', cut: 1, wanted: 'The full call isn’t available.' },
])('it follows repeated search IDs only when the transcript is $name', async (row) => {
  const ctx = setupTest();

  const turn = buildMockTurn({
    tools: [
      { name: 'tool_search', actionID: null, outcome: 'done' },
      { name: 'tool_search', actionID: null, outcome: 'done' },
    ],
  });

  const records = [
    buildMockTranscriptRecord(),
    ...(row.silent === true
      ? [
          buildMockTranscriptRecord({
            eventID: 'silent',
            kind: 'message',
            detail: { toolUses: [{ id: 'same', name: 'turn_end_silently' }] },
          }),
          buildMockTranscriptRecord({
            eventID: 'silent-input',
            kind: 'tool-use-input',
            detail: { toolUseID: 'same' },
          }),
          buildMockTranscriptRecord({
            eventID: 'silent-result',
            kind: 'tool-use-ended',
            detail: { toolUseID: 'same', outcome: 'invalid' },
          }),
        ]
      : []),
    ...['first', 'second'].flatMap((word) => [
      buildMockTranscriptRecord({
        eventID: word,
        kind: 'message',
        detail: { toolUses: [{ id: 'same', name: 'tool_search' }] },
      }),
      buildMockTranscriptRecord({
        eventID: `${word}-input`,
        kind: 'tool-use-input',
        detail: { toolUseID: 'same' },
        text: JSON.stringify({ input: { query: word } }),
      }),
      buildMockTranscriptRecord({
        eventID: `${word}-result`,
        kind: 'tool-use-ended',
        detail: { toolUseID: 'same', outcome: 'done' },
        text: JSON.stringify({ text: `Found the ${word} tool` }),
      }),
    ]),
    buildMockTranscriptRecord({ eventID: 'end', kind: 'turn-ended' }),
  ];

  ctx.stub.updateValue('agent.transcript', records.slice(row.cut));

  ctx.showReply({
    messageID: 'msg-2',
    name: 'Oriole',
    inboxID: 'east',
    turn,
    shown: [],
    tools: collectPlacedTools(turn, new Map()),
  });

  await ctx.user.click(ctx.rendered.getByRole('button', { name: '2 tool calls' }));

  const searches = ctx.rendered.getAllByRole('button', { name: 'Searched for a tool' });
  const [, second] = searches;

  invariant(second !== undefined);

  await ctx.user.click(second);
  await ctx.rendered.findByText(row.wanted);

  expect(ctx.rendered.queryByText('Found the first tool')).toBeNull();
  expect(ctx.stub.calls.map((call) => call.operation)).toStrictEqual(['agent.transcript']);
});

test('it copies the recorded turn without adding later action results or fetching the model input', async () => {
  const ctx = setupTest();

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Copy turn record' }));

  const status = await ctx.rendered.findByRole('status');

  expect(status).toHaveTextContent('Copied');

  await expect(navigator.clipboard.readText()).resolves.toBe(JSON.stringify(ctx.turn, null, 2));

  expect(ctx.read).not.toHaveBeenCalled();
  expect(ctx.stub.calls).toStrictEqual([]);
});

test('it offers the same record as selectable text when the browser refuses to copy', async () => {
  const ctx = setupTest();
  const refuse = spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('refused'));

  onTestFinished(() => {
    refuse.mockRestore();
  });

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Copy turn record' }));

  const fallback = await ctx.rendered.findByRole('alert');

  expect(fallback).toHaveTextContent('Select the record');

  const record = ctx.rendered.getByRole('textbox', { name: 'Turn record' });
  const button = ctx.rendered.getByRole('button', { name: 'Copy turn record' });

  button.focus();

  // past the button that closes the details
  await ctx.user.tab();
  await ctx.user.tab();

  expect(record).toHaveFocus();
  expect(record).toHaveAttribute('readonly');

  await ctx.user.keyboard('{Control>}a{/Control}');

  const selected = await ctx.user.copy();

  expect(selected?.getData('text/plain')).toBe(JSON.stringify(ctx.turn, null, 2));
});

test('it can fold the model input again after an unavailable request', async () => {
  const ctx = setupTest();

  await ctx.user.click(ctx.rendered.getByRole('button', { name: /^Inspect model input/u }));
  await ctx.rendered.findByText('Model input unavailable.');
  await ctx.user.click(ctx.rendered.getByRole('button', { name: /^Hide model input/u }));

  expect(ctx.rendered.queryByText('Model input unavailable.')).toBeNull();

  expect(ctx.rendered.getByRole('button', { name: /^Inspect model input/u })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
});

test('it brings an earlier reply into view only when you navigate to it', async () => {
  const ctx = setupTest();
  const target = ctx.rendered.getByText('An earlier reply');
  const scroll = spyOn(target, 'scrollIntoView');

  onTestFinished(() => {
    scroll.mockRestore();
  });

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Earlier' }));

  expect(ctx.onMove).toHaveBeenCalledWith('msg-1');
  expect(scroll).toHaveBeenCalledWith({ block: 'nearest' });
});

test('it shows the exact turn as text without reading an action or a model request', async () => {
  const ctx = setupTest();

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Show raw turn record' }));

  expect(ctx.rendered.getByRole('textbox', { name: 'Turn record' })).toHaveValue(
    JSON.stringify(ctx.turn, null, 2),
  );

  expect(ctx.stub.calls).toStrictEqual([]);
  expect(ctx.read).not.toHaveBeenCalled();
});

test('it opens every available action and the model input from one control', async () => {
  const ctx = setupTest();

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Open all' }));
  await ctx.rendered.findByText('Model input unavailable.');

  const result = await ctx.rendered.findByRole('region', { name: 'Result' });

  expect(result).toHaveTextContent('damp');
  expect(ctx.rendered.getByRole('button', { name: 'Close all' })).toBeVisible();
  expect(ctx.stub.calls.filter((call) => call.operation === 'kernel.result')).toHaveLength(1);
});

test('it lets you navigate back twice from the keyboard', async () => {
  const ctx = setupTest();

  ctx.rendered.getByRole('button', { name: 'Earlier' }).focus();

  await ctx.user.keyboard('{Enter}');

  ctx.showEarlier();

  await ctx.user.keyboard('{Enter}');

  expect(ctx.onMove.mock.calls).toStrictEqual([['msg-1'], ['msg-0']]);
});

test('it opens model input from the context count and names the action for a screen reader', async () => {
  const ctx = setupTest();

  await ctx.user.click(ctx.rendered.getByText('37 of 200 context tokens'));

  expect(
    ctx.rendered.getByRole('button', { name: /Hide model input.*37 of 200 context tokens/u }),
  ).toHaveAttribute('aria-expanded', 'true');
});

test('it follows the selected reply as a live update grows below it without scrolling', async () => {
  const ctx = setupTest();
  const target = ctx.rendered.getByText('The current reply');
  const list = ctx.rendered.getByRole('list', { name: 'Conversation' });
  const container = list.parentElement ?? document.body;

  const view = spyOn(container, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(0, 0, 400, 600),
  );

  const reply = spyOn(target, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(40, 210, 260, 50),
  );

  onTestFinished(() => {
    view.mockRestore();
    reply.mockRestore();
  });

  const dialog = ctx.rendered.getByRole('dialog');
  const next = document.createElement('li');

  list.append(next);

  await waitFor(() => {
    expect(dialog.style.getPropertyValue('--dialog-cutout')).toContain('204px');
  });

  reply.mockReturnValue(new DOMRect(40, 150, 260, 50));

  next.textContent = 'A new answer is arriving.';

  await waitFor(() => {
    expect(dialog.style.getPropertyValue('--dialog-cutout')).toContain('144px');
  });
});

test('it keeps a call without an action on screen when reading the transcript again fails', async () => {
  const ctx = setupTest();

  const turn = buildMockTurn({
    tools: [{ name: 'tool_search', actionID: null, outcome: 'done' }],
  });

  ctx.stub.updateValue('agent.transcript', [
    buildMockTranscriptRecord(),
    buildMockTranscriptRecord({
      eventID: 'use',
      kind: 'message',
      detail: { toolUses: [{ id: 'only', name: 'tool_search' }] },
    }),
    buildMockTranscriptRecord({
      eventID: 'input',
      kind: 'tool-use-input',
      detail: { toolUseID: 'only' },
      text: JSON.stringify({ input: { query: 'trowel' } }),
    }),
    buildMockTranscriptRecord({
      eventID: 'result',
      kind: 'tool-use-ended',
      detail: { toolUseID: 'only', outcome: 'done' },
      text: JSON.stringify({ text: 'Found the trowel tool' }),
    }),
    buildMockTranscriptRecord({ eventID: 'end', kind: 'turn-ended' }),
  ]);

  ctx.showReply({
    messageID: 'msg-2',
    name: 'Oriole',
    inboxID: 'east',
    turn,
    shown: [],
    tools: collectPlacedTools(turn, new Map()),
  });

  await ctx.user.click(ctx.rendered.getByRole('button', { name: '1 tool call' }));
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Searched for a tool' }));
  await ctx.rendered.findByText('Found the trowel tool');

  ctx.stub.updateResult('agent.transcript', { kind: 'unreachable', operation: 'agent.transcript' });

  reconnectBrowser();

  await ctx.rendered.findByText(/^The call did not load\./u);

  expect(ctx.rendered.getByText('Found the trowel tool')).toBeVisible();
});
