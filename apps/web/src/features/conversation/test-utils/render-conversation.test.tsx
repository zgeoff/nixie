import { expect, test } from 'bun:test';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { buildMockThreadMessage } from './build-mock-thread-message.ts';
import { buildMockThreadRead } from './build-mock-thread-read.ts';
import { renderConversation } from './render-conversation.tsx';

test('it shows the messages, and what the live stream tells', async () => {
  const stub = buildStubNixie({
    'conversation.read-thread': buildMockThreadRead({
      messages: [buildMockThreadMessage({ text: 'How are the ferns?' })],
    }),
    'kernel.actors': [],
    'kernel.questions': [],
  });

  const page = renderConversation(stub);

  await page.rendered.findByText('How are the ferns?');

  page.open();
  page.preview({ kind: 'turn-started', threadID: 'conversation', turnID: 'turn-1' });

  const interrupt = await page.rendered.findByRole('button', { name: 'Interrupt' });

  expect(interrupt).toBeEnabled();
});
