import { expect, test } from 'bun:test';
import { toWirePreview } from './to-wire-preview.ts';

test("it drops an update of another thread, such as a task's", () => {
  const preview = toWirePreview({
    kind: 'text-delta',
    messageID: 'message-1',
    threadID: 'task-9',
    turnID: 't-1',
    text: 'Hi',
  });

  expect(preview).toBeNull();
});

test.each([
  [
    { kind: 'turn-started', threadID: 'conversation', turnID: 't-1' },
    { kind: 'turn-started', threadID: 'conversation', turnID: 't-1' },
  ],
  [
    {
      kind: 'text-delta',
      messageID: 'message-1',
      threadID: 'conversation',
      turnID: 't-1',
      text: 'Hi',
    },
    {
      kind: 'text-delta',
      messageID: 'message-1',
      threadID: 'conversation',
      turnID: 't-1',
      text: 'Hi',
    },
  ],
  [
    { kind: 'call', threadID: 'conversation', turnID: 't-1', name: 'notebook_write' },
    { kind: 'tool-use', threadID: 'conversation', turnID: 't-1', name: 'notebook_write' },
  ],
  [
    {
      kind: 'call-ended',
      threadID: 'conversation',
      turnID: 't-1',
      name: 'notebook_write',
      outcome: 'asked',
    },
    {
      kind: 'tool-use-ended',
      threadID: 'conversation',
      turnID: 't-1',
      name: 'notebook_write',
      outcome: 'asked',
    },
  ],
  [
    {
      kind: 'call-ended',
      threadID: 'conversation',
      turnID: 't-1',
      name: 'notebook_write',
      outcome: 'gated',
    },
    {
      kind: 'tool-use-ended',
      threadID: 'conversation',
      turnID: 't-1',
      name: 'notebook_write',
      outcome: 'gated',
    },
  ],
  [
    {
      kind: 'call-ended',
      threadID: 'conversation',
      turnID: 't-1',
      name: 'notebook_write',
      outcome: 'unknown',
    },
    {
      kind: 'tool-use-ended',
      threadID: 'conversation',
      turnID: 't-1',
      name: 'notebook_write',
      outcome: 'unknown',
    },
  ],
  [
    { kind: 'turn-ended', threadID: 'conversation', turnID: 't-1', outcome: 'interrupted' },
    { kind: 'turn-ended', threadID: 'conversation', turnID: 't-1', outcome: 'interrupted' },
  ],
  [
    {
      kind: 'retry-wait',
      threadID: 'conversation',
      turnID: 't-1',
      reason: 'overloaded',
      nextAtMs: 30_000,
    },
    { kind: 'retry-wait', threadID: 'conversation', reason: 'overloaded', nextAtMs: 30_000 },
  ],
  [
    {
      kind: 'model-wait',
      threadID: 'conversation',
      turnID: 't-1',
      waitsFor: { kind: 'sandbox-host' },
    },
    { kind: 'model-wait', threadID: 'conversation', waitsFor: { kind: 'sandbox-host' } },
  ],
  [
    { kind: 'retry-wait-ended', threadID: 'conversation', turnID: 't-1' },
    { kind: 'retry-wait-ended', threadID: 'conversation' },
  ],
] as const)('it carries %p to the client as %p', (update, preview) => {
  expect(toWirePreview(update)).toStrictEqual(preview);
});
