import { expect, test } from 'bun:test';
import { buildMockAction } from './build-mock-action.ts';

test('it builds an action with a send only when it is given how far one is', () => {
  const asked = buildMockAction({ id: 'a-1', result: 'asked', sentence: 'Dig a bed' });

  const sending = buildMockAction({
    id: 'a-2',
    result: 'sending',
    sentence: 'Order seeds',
    state: 'queued',
  });

  expect({ asked: asked.sends, sending: sending.sends }).toStrictEqual({
    asked: [],
    sending: [{ sendID: 'a-2/send', outcome: 'pending', state: 'queued', sources: [] }],
  });
});
