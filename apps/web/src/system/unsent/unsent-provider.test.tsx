import { expect, test } from 'bun:test';
import { act } from '@testing-library/react';
import { waitFor } from '@zgeoff/testing';
import { LiveProvider } from '../live/live-provider.tsx';
import type { WebModule } from '../modules/types.ts';
import { buildLiveStreams } from '../test-utils/build-live-streams.ts';
import { buildMockWireEvent } from '../test-utils/build-mock-wire-event.ts';
import { buildStubDevice } from '../test-utils/build-stub-device.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { buildStubPage } from '../test-utils/build-stub-page.ts';
import { render } from '../test-utils/render.tsx';
import { buildMessageSend } from './build-message-send.ts';
import { UnsentProvider } from './unsent-provider.tsx';
import { useUnsentMessages } from './use-unsent-messages.ts';
import type { UnsentMessages } from './use-unsent-messages.ts';

function setupTest() {
  const stub = buildStubNixie({ 'conversation.post': { messageID: 'message-1' } });
  const device = buildStubDevice();
  const streams = buildLiveStreams();
  const page = buildStubPage();

  const garden: WebModule<string> = {
    name: 'garden',
    sends: [buildMessageSend('conversation.post', (message) => ({ text: message.text }))],
  };

  const shown: { unsent: UnsentMessages | null } = { unsent: null };

  const GardenPage = () => {
    const unsent = useUnsentMessages();

    shown.unsent = unsent;

    return (
      <output>
        {unsent.entries
          .map((entry) => `${entry.state} ${String(entry.message.failures)}`)
          .join(', ')}
      </output>
    );
  };

  return {
    write: () => {
      act(() => {
        shown.unsent?.add({
          operation: 'conversation.post',
          about: null,
          text: 'Water the ferns.',
        });
      });
    },
    stub,
    device,
    streams,
    page,
    openPage: () =>
      render(
        <LiveProvider onRefused={() => {}}>
          <UnsentProvider onSignedOut={() => {}} sessionID="session-1">
            <GardenPage />
          </UnsentProvider>
        </LiveProvider>,
        {
          modules: [garden],
          nixie: {
            ...stub.nixie,
            page: page.view,
            storage: device.buildTab(),
            client: { ...stub.nixie.client, follow: streams.clientFollow },
          },
        },
      ),
  };
}

test('it sends a waiting message at once when the network comes back', async () => {
  const ctx = setupTest();

  ctx.stub.hold('conversation.post').reject(new TypeError('Failed to fetch'));

  const rendered = ctx.openPage();

  ctx.write();

  await rendered.findByText('waiting 1');

  ctx.stub.release('conversation.post');

  act(() => {
    globalThis.dispatchEvent(new Event('online'));
  });

  await rendered.findByText('sent 1');

  expect([...ctx.device.texts.keys()]).toStrictEqual(['nixie.unsent.posted']);
});

test('it sends a waiting message at once when you come back to the tab', async () => {
  const ctx = setupTest();

  ctx.stub.hold('conversation.post').reject(new TypeError('Failed to fetch'));

  const rendered = ctx.openPage();

  ctx.write();

  await rendered.findByText('waiting 1');

  ctx.stub.release('conversation.post');

  act(() => {
    ctx.page.hide();
    ctx.page.show();
  });

  await rendered.findByText('sent 1');

  expect([...ctx.device.texts.keys()]).toStrictEqual(['nixie.unsent.posted']);
});

test('it warns before the page closes only while a message is not stored', () => {
  const ctx = setupTest();

  ctx.openPage();
  ctx.stub.hold('conversation.post');
  ctx.write();

  const closesFreely = globalThis.dispatchEvent(new Event('beforeunload', { cancelable: true }));

  ctx.device.refuses.texts = true;

  ctx.write();

  const closes = globalThis.dispatchEvent(new Event('beforeunload', { cancelable: true }));

  expect({ closesFreely, closes }).toStrictEqual({ closesFreely: true, closes: false });
});

test('it asks nixie again about a message whose answer was lost, once something is forgotten', async () => {
  const ctx = setupTest();

  ctx.stub.loseAnswer('conversation.post');

  const rendered = ctx.openPage();

  ctx.write();

  await rendered.findByText('waiting 1');

  const before = ctx.stub.finds.length;

  await act(async () => {
    ctx.streams.opened[0]?.push({
      kind: 'event',
      event: buildMockWireEvent({
        eventKind: 'events.erased',
        subject: { type: 'threads.message', id: 'subject-1' },
      }),
    });

    // the stream hands the event on in a later turn
    await Promise.resolve();
  });

  act(() => {
    globalThis.dispatchEvent(new Event('online'));
  });

  await waitFor(() => {
    expect({ stored: [...ctx.device.texts.keys()], posts: ctx.stub.calls.length }).toStrictEqual({
      stored: ['nixie.unsent.posted'],
      posts: 1,
    });
  });

  expect(ctx.stub.finds.length).toBeGreaterThan(before);
});
