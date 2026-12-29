import { expect, test } from 'bun:test';
import { buildMockActionRecord } from '../../../system/test-utils/build-mock-action-record.ts';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../../system/test-utils/render.tsx';
import { HeldLine } from './held-line.tsx';

test.each([
  ['Pause threads.thread conversation.', 'This conversation is paused. Open Options to resume it.'],
  ['Stop the conversation', 'This conversation is stopped. Open Options to restart it.'],
])('it says where to let the conversation go on after "%s"', async (sentence, words) => {
  const stub = buildStubNixie({
    'kernel.status': {
      holds: [
        {
          subject: { type: 'threads.thread', id: 'conversation' },
          reason: 'kernel.paused',
          sinceMs: 1000,
        },
      ],
      failing: [],
      leftOut: [],
      refusedPlaces: [],
    },
    'kernel.activity': {
      records: [buildMockActionRecord({ summary: { sentence, fields: [] } })],
      nextAfterSeq: 9,
      nextBeforeSeq: null,
      hasMore: false,
      isStoppedEarly: false,
    },
  });

  const rendered = render(<HeldLine />, { nixie: stub.nixie });

  const line = await rendered.findByText(words);

  expect(line).toBeVisible();
});
