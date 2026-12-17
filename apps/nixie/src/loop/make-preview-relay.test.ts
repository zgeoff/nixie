import { expect, test } from 'bun:test';
import type { WirePreview } from '@heynixie/contract';
import { makePreviewRelay } from './make-preview-relay.ts';

function setupTest() {
  const relay = makePreviewRelay();
  const written: WirePreview[] = [];

  return {
    relay,
    written,
    connect: () => {
      relay.connect((preview) => {
        written.push(preview);
      });
    },
  };
}

test('it drops the updates that come before a writer connects', () => {
  const ctx = setupTest();

  ctx.relay.writeUpdate({ kind: 'turn-started', threadID: 'conversation', turnID: 't-1' });
  ctx.connect();

  expect(ctx.written).toStrictEqual([]);
});

test("it writes the conversation's updates as previews, in order, and none of a task's", () => {
  const ctx = setupTest();

  ctx.connect();
  ctx.relay.writeUpdate({ kind: 'turn-started', threadID: 'conversation', turnID: 't-1' });
  ctx.relay.writeUpdate({ kind: 'text-delta', threadID: 'task-9', turnID: 't-2', text: 'Kale' });

  ctx.relay.writeUpdate({
    kind: 'text-delta',
    threadID: 'conversation',
    turnID: 't-1',
    text: 'Peas',
  });

  expect(ctx.written).toStrictEqual([
    { kind: 'turn-started', threadID: 'conversation', turnID: 't-1' },
    { kind: 'text-delta', threadID: 'conversation', turnID: 't-1', text: 'Peas' },
  ]);
});
