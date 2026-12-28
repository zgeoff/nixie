import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../../system/test-utils/render-with-router.tsx';
import { conversationModule } from '../conversation-module.tsx';
import { MessageSource } from '../message-source.tsx';
import { ThreadMessageItem } from '../thread-message-item.tsx';
import { buildMockThreadPage } from './test-utils/build-mock-thread-page.ts';

// A report from another thread, as the main conversation shows it.
function setupTest() {
  const stub = buildStubNixie({ 'conversation.history': buildMockThreadPage() });

  return {
    stub,
    render: () =>
      renderWithRouter(
        <ul>
          <ThreadMessageItem atMs={1200} messageID="msg-1" threadID="thread-1">
            <li>
              The morning boat is $42. <MessageSource atMs={1200} threadID="thread-1" />
            </li>
          </ThreadMessageItem>
        </ul>,
        { nixie: stub.nixie, modules: [conversationModule] },
      ),
  };
}

test('it keeps the words of a report and links them to their thread', async () => {
  const ctx = setupTest();
  const rendered = ctx.render();

  const link = await rendered.findByRole('link', { name: 'Ferry fares' });

  const shown = {
    words: rendered.getByRole('listitem').textContent,
    href: link.getAttribute('href'),
  };

  expect(shown).toStrictEqual({
    words: 'The morning boat is $42. Ferry fares',
    href: '/threads/thread-1',
  });
});

test('it shows a message with no link when nixie has no such thread', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('conversation.history', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'not-found' },
  });

  const rendered = ctx.render();

  await waitFor(() => {
    invariant(rendered.queryByText(/morning boat/u), 'the message does not show yet');
  });

  expect(rendered.queryByRole('link')).toBeNull();
});
