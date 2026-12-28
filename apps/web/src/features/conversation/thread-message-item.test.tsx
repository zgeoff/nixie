import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import type { Origin } from '../../system/modules/types.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { MessageSource } from './message-source.tsx';
import { ThreadMessageItem } from './thread-message-item.tsx';

function setupTest() {
  const stub = buildStubNixie({});

  return {
    user: userEvent.setup(),
    render: (describeThread: () => Promise<Origin | null>) =>
      renderWithRouter(
        <ThreadMessageItem atMs={1200} messageID="msg-1" threadID="garden/bed-1">
          <li>
            The bed is dug. <MessageSource atMs={1200} threadID="garden/bed-1" />
          </li>
        </ThreadMessageItem>,
        {
          nixie: stub.nixie,
          modules: [
            { name: 'shed', describeThread: () => Promise.resolve(null) },
            { name: 'garden', describeThread },
          ],
        },
      ),
  };
}

test('it shows a message from another thread as one line that opens the page of that thread', async () => {
  const ctx = setupTest();

  const rendered = ctx.render(() =>
    Promise.resolve({ label: 'the north bed', to: '/beds', hash: 'at-1200' }),
  );

  const link = await rendered.findByRole('link', {
    name: 'Received a message from the north bed',
  });

  const words = rendered.getByRole('listitem').textContent;

  await ctx.user.click(link);

  expect({ words, page: rendered.router.state.location.href }).toStrictEqual({
    words: 'Received a message from the north bed',
    page: '/beds#at-1200',
  });
});

test('it shows the whole message when no module has a page for the thread', async () => {
  const ctx = setupTest();
  const rendered = ctx.render(() => Promise.resolve(null));

  const message = await rendered.findByText('The bed is dug.');

  expect(message).toBeVisible();
});

test('it shows the whole message when the module that owns the thread fails to answer', async () => {
  const ctx = setupTest();
  const rendered = ctx.render(() => Promise.reject(new Error('the shed is locked')));

  const message = await rendered.findByText('The bed is dug.');

  expect(message).toBeVisible();
});

test('it keeps the words of the message off the page until it knows whether the thread has a page', async () => {
  const ctx = setupTest();
  const rendered = ctx.render(() => new Promise(() => {}));

  const line = await rendered.findByRole('listitem');

  expect(line).toHaveTextContent(/^Received a message…$/u);
});
