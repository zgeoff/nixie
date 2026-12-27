import { expect, test } from 'bun:test';
import { createJourneyResponder } from './create-journey-responder.ts';

test('it records the request that the scripted turn answers', async () => {
  const responder = createJourneyResponder([
    (body) => ({ blocks: [{ type: 'text', text: `Counted ${body}` }], stopReason: 'end_turn' }),
  ]);

  const response = await responder.answerRequest(
    new Request('https://model.example.test/v1/messages', { method: 'POST', body: 'five' }),
  );

  const text = await response.text();

  expect({ requests: responder.requests, text }).toStrictEqual({
    requests: ['five'],
    text: expect.stringContaining('Counted five'),
  });
});

test('it gives the in-process model a fixed origin', () => {
  const responder = createJourneyResponder([]);
  const direct = responder.buildDirect();

  expect(direct.providers?.[0]?.reaches.origin).toBe('https://model.example.test');
});
