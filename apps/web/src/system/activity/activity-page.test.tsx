import { expect, test } from 'bun:test';
import { buildMockActionRecord } from '../test-utils/build-mock-action-record.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../test-utils/render-with-router.tsx';
import { ActivityPage } from './activity-page.tsx';

test('it lists a send that nixie gave up on, but may have sent, as maybe sent', async () => {
  const stub = buildStubNixie({
    'kernel.actors': [],
    'kernel.activity': {
      records: [
        buildMockActionRecord({
          summary: { sentence: 'Order the bulbs', fields: [] },
          result: 'sent',
          sends: [{ sendID: 'send-1', outcome: 'abandoned', mayHaveGone: true, sources: [] }],
        }),
      ],
      nextAfterSeq: 1,
      nextBeforeSeq: null,
      hasMore: false,
      isStoppedEarly: false,
    },
  });

  const rendered = renderWithRouter(<ActivityPage />, { nixie: stub.nixie });

  const row = await rendered.findByRole('listitem');

  expect(row).toHaveTextContent('Order the bulbs → may have been sent, and no more tries');
});
