import { expect, test } from 'bun:test';
import type { WirePreview } from '@heynixie/contract';
import { makePreviewWriter } from './make-preview-writer.ts';

test('it writes the updates of every thread as previews, in order', () => {
  const written: WirePreview[] = [];

  const writeUpdate = makePreviewWriter({
    writeTurnPreview: (preview) => {
      written.push(preview);
    },
  });

  writeUpdate({ kind: 'turn-started', threadID: 'conversation', turnID: 't-1' });

  writeUpdate({
    kind: 'text-delta',
    messageID: 'message-1',
    threadID: 'second-inbox',
    turnID: 't-2',
    text: 'Kale',
  });

  writeUpdate({
    kind: 'text-delta',
    messageID: 'message-1',
    threadID: 'conversation',
    turnID: 't-1',
    text: 'Peas',
  });

  expect(written).toStrictEqual([
    { kind: 'turn-started', threadID: 'conversation', turnID: 't-1' },
    {
      kind: 'text-delta',
      messageID: 'message-1',
      threadID: 'second-inbox',
      turnID: 't-2',
      text: 'Kale',
    },
    {
      kind: 'text-delta',
      messageID: 'message-1',
      threadID: 'conversation',
      turnID: 't-1',
      text: 'Peas',
    },
  ]);
});
