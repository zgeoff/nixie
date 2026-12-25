import { expect, test } from 'bun:test';
import { buildMockActionRecord } from '../../system/test-utils/build-mock-action-record.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { PastCallPage } from './past-call-page.tsx';
import { buildMockListedCall } from './test-utils/build-mock-listed-call.ts';

test('it shows how a call ended, every line and what it did', async () => {
  const stub = buildStubNixie({
    'calls.list': {
      calls: [
        buildMockListedCall({
          startedBy: 'assistant',
          endedBy: 'you',
          reason: 'The seedlings need water.',
        }),
      ],
      hasMore: false,
    },
    'threads.read': {
      entries: [
        { messageID: 'line-1', who: 'user', atMs: 5000, text: 'Which bed?', isCut: false },
        { messageID: 'line-2', who: 'assistant', atMs: 6000, text: null, isCut: false },
      ],
      next: null,
    },
    'kernel.activity': {
      records: [buildMockActionRecord({ id: 'action-9' })],
      nextAfterSeq: 0,
      nextBeforeSeq: null,
      hasMore: false,
      isStoppedEarly: false,
    },
    'kernel.actors': [],
  });

  const rendered = renderWithRouter(<PastCallPage callID="call-1" />, { nixie: stub.nixie });

  await rendered.findByText('Which bed?');
  await rendered.findByRole('list', { name: 'Actions of the call' });

  expect({
    ended: rendered.queryAllByText(/nixie called · 2 minutes · You hung up\./u).length,
    reason: rendered.queryAllByText('nixie rang because: The seedlings need water.').length,
    forgotten: rendered.queryAllByText('Forgotten').length,
    about: stub.calls.find((call) => call.operation === 'kernel.activity')?.input,
    words: stub.calls.find((call) => call.operation === 'threads.read')?.input,
  }).toStrictEqual({
    ended: 1,
    reason: 1,
    forgotten: 1,
    about: {
      about: { type: 'threads.thread', id: 'calls/call-1' },
      newestFirst: true,
      limit: 100,
    },
    words: { threadID: 'calls/call-1', limit: 50 },
  });
});

test('it says so when nixie knows no such call', async () => {
  const stub = buildStubNixie({ 'calls.list': { calls: [], hasMore: false } });
  const rendered = renderWithRouter(<PastCallPage callID="call-9" />, { nixie: stub.nixie });

  await expect(
    rendered.findByText('nixie has no record of this call.'),
  ).resolves.toBeInTheDocument();
});
