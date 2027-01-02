import { expect, test } from 'bun:test';
import { buildMockActionRecord } from '../../../system/test-utils/build-mock-action-record.ts';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../../system/test-utils/render.tsx';
import { HeldLine } from './held-line.tsx';

test.each([
  [
    'Pause threads.thread conversation.',
    false,
    'This conversation is paused. Open Options to resume it.',
  ],
  [
    'Pause threads.thread conversation.',
    true,
    'Pause requested. Open Options to resume the conversation.',
  ],
] as const)(
  'it says where to let the conversation go on after "%s", with a turn under way: %s',
  async (sentence, hasTurn, words) => {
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

    const rendered = render(
      <HeldLine hasTurn={hasTurn} inboxIDs={['conversation']} threadID="conversation" />,
      {
        nixie: stub.nixie,
      },
    );

    const line = await rendered.findByText(words);

    expect(line).toBeVisible();
  },
);

test('it says that an ordinary thread is paused', async () => {
  const stub = buildStubNixie({
    'kernel.status': {
      holds: [
        {
          subject: { type: 'conversation.thread', id: 'orchard' },
          reason: 'kernel.paused',
          sinceMs: 1000,
        },
      ],
      failing: [],
      leftOut: [],
      refusedPlaces: [],
    },
  });

  const rendered = render(<HeldLine hasTurn={false} inboxIDs={[]} threadID="orchard" />, {
    nixie: stub.nixie,
  });

  const line = await rendered.findByText('This conversation is paused. Open Options to resume it.');

  expect(line).toBeVisible();
});
