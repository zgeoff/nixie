import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { threadsModule } from '../../modules/index.ts';
import { burstQuietMs } from '../../system/live/create-burst-gatherer.ts';
import { LiveProvider } from '../../system/live/live-provider.tsx';
import { buildLiveStreams } from '../../system/test-utils/build-live-streams.ts';
import { buildMockWireEvent } from '../../system/test-utils/build-mock-wire-event.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../../system/test-utils/build-stub-timer.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { MessageSource } from './message-source.tsx';

function setupTest() {
  const streams = buildLiveStreams();
  const stub = buildStubNixie({});
  const timer = buildStubTimer();

  const updateSubject = (subject: string) => {
    stub.updateValue('conversation.read-thread', {
      thread: {
        threadID: 'orchard',
        subject,
        membershipVersion: 1,
        participants: [],
        heartbeatMinutes: null,
      },
      messages: [],
      next: null,
    });
  };

  return {
    streams,
    timer,
    updateSubject,
    countReads: () =>
      stub.calls.filter((call) => call.operation === 'conversation.read-thread').length,
    render: (page: ReactElement) =>
      renderWithRouter(<LiveProvider onRefused={() => {}}>{page}</LiveProvider>, {
        modules: [threadsModule],
        nixie: {
          ...stub.nixie,
          client: { ...stub.nixie.client, follow: streams.clientFollow },
          startTimer: timer.startTimer,
        },
      }),
  };
}

test.each(['conversation.message', 'threads.message'])(
  'it drops the words of a forgotten %s from the link to its thread',
  async (type) => {
    const ctx = setupTest();

    ctx.updateSubject('Where I hid the spare key');

    const rendered = ctx.render(<MessageSource atMs={1000} threadID="orchard" />);

    ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 1, feedID: 'feed-1' });

    await rendered.findByRole('link', { name: 'Where I hid the spare key' });

    ctx.updateSubject('Thread');

    ctx.streams.opened[0]?.push({
      kind: 'event',
      event: buildMockWireEvent({
        seq: 2,
        eventKind: 'events.erased',
        subject: { type, id: 'opening' },
      }),
    });

    await waitFor(() => {
      ctx.timer.advance(burstQuietMs);

      expect(ctx.countReads()).toBe(2);
    });

    const link = await rendered.findByRole('link', { name: 'Thread' });

    expect(link).toHaveAttribute('href', '/threads/orchard');
  },
);
