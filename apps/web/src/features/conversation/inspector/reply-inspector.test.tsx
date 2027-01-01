import { expect, mock, onTestFinished, spyOn, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { buildMockActionRecord } from '../../../system/test-utils/build-mock-action-record.ts';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../../system/test-utils/render.tsx';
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
  const replies = [earlier, reply];
  const onMove = mock<(id: string) => void>();

  const rendered = render(
    <>
      <ol aria-label="Conversation">
        <li id="message-msg-1">An earlier reply</li>
        <li id="message-msg-2">The current reply</li>
      </ol>
      <ReplyInspector
        reply={reply}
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
    </>,
    { nixie: stub.nixie },
  );

  return { user, stub, read, rendered, turn, onMove };
}

test('it identifies the selected reply and counts tool calls without fetching their contents', () => {
  const ctx = setupTest();

  expect(ctx.rendered.getByText('The bed is still damp.')).toBeVisible();
  expect(ctx.rendered.getByRole('heading', { name: '2 tool calls' })).toBeVisible();
  expect(ctx.rendered.getByText('37 of 200 context tokens')).toBeVisible();
  expect(ctx.rendered.getByText('check_soil → refused its input')).toBeVisible();
  expect(ctx.rendered.getByRole('button', { name: 'garden.probe → done' })).toBeEnabled();
  expect(ctx.read).not.toHaveBeenCalled();
  expect(ctx.stub.calls).toStrictEqual([]);
});

test('it shows the actual tool name beside a result with a different operation name', async () => {
  const ctx = setupTest();

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'garden.probe → done' }));

  const result = await ctx.rendered.findByRole('region', { name: 'Result' });

  expect(result).toHaveTextContent('damp');
  expect(ctx.rendered.getByText('check_soil')).toBeVisible();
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

  await ctx.user.tab();

  expect(record).toHaveFocus();
  expect(record).toHaveAttribute('readonly');

  await ctx.user.keyboard('{Control>}a{/Control}');

  const selected = await ctx.user.copy();

  expect(selected?.getData('text/plain')).toBe(JSON.stringify(ctx.turn, null, 2));
});

test('it can fold the model input again after an unavailable request', async () => {
  const ctx = setupTest();

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Inspect model input' }));
  await ctx.rendered.findByText('Model input unavailable.');
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Hide model input' }));

  expect(ctx.rendered.queryByText('Model input unavailable.')).toBeNull();

  expect(ctx.rendered.getByRole('button', { name: 'Inspect model input' })).toHaveAttribute(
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
