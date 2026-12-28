import { expect, test } from 'bun:test';
import { LiveProvider } from '../../../system/live/live-provider.tsx';
import { buildLiveStreams } from '../../../system/test-utils/build-live-streams.ts';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../../system/test-utils/render-with-router.tsx';
import { UnsentProvider } from '../../../system/unsent/unsent-provider.tsx';
import { conversationModule } from '../conversation-module.tsx';
import { Conversation } from '../conversation.tsx';
import { OutboxProvider } from '../outbox-provider.tsx';
import { buildMockMessage } from '../test-utils/build-mock-message.ts';
import { buildMockThreadSummary } from './test-utils/build-mock-thread-summary.ts';
import type { ThreadSummary } from './types.ts';

// The main conversation's page, holding one request that started a check.
function setupTest(check: Partial<ThreadSummary>) {
  const stub = buildStubNixie({
    'conversation.read': [buildMockMessage({ messageID: 'msg-asked', text: 'Compare them.' })],
    'conversation.find': {
      items: [
        buildMockThreadSummary({
          origin: { threadID: 'conversation', messageID: 'msg-asked' },
          ...check,
        }),
      ],
      next: null,
    },
    'kernel.actors': [],
  });

  const streams = buildLiveStreams();

  return {
    stub,
    render: () =>
      renderWithRouter(
        <LiveProvider onRefused={() => {}}>
          <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
            <OutboxProvider>
              <Conversation />
            </OutboxProvider>
          </UnsentProvider>
        </LiveProvider>,
        {
          modules: [conversationModule],
          nixie: { ...stub.nixie, client: { ...stub.nixie.client, follow: streams.clientFollow } },
        },
      ),
  };
}

test('it shows how a check stands beside the request that started it', async () => {
  const ctx = setupTest({ state: 'waiting' });
  const rendered = ctx.render();

  const open = await rendered.findByRole('link', { name: 'Open' });

  const shown = {
    line: open.closest('li')?.textContent,
    href: open.getAttribute('href'),
    asked: ctx.stub.calls.find((call) => call.operation === 'conversation.find')?.input,
  };

  expect(shown).toStrictEqual({
    line: 'Ferry fares · Waiting Open',
    href: '/threads/thread-1',
    asked: { originThreadID: 'conversation' },
  });
});

test('it links the status of a finished check to its answer', async () => {
  const ctx = setupTest({ state: 'finished', messageID: 'msg-answer' });
  const rendered = ctx.render();

  const answer = await rendered.findByRole('link', { name: 'Open the answer' });

  expect(answer).toHaveAttribute('href', '/threads/thread-1?message=msg-answer');
});
