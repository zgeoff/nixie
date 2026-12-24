import { expect, test } from 'bun:test';
import { buildRingPayload } from './build-ring-payload.ts';

test('it links the ring and says nothing of the call', () => {
  expect(buildRingPayload('/call?ring=cq4t7w', 'https://nixie.example.org')).toStrictEqual({
    text: 'nixie is calling',
    link: 'https://nixie.example.org/call?ring=cq4t7w',
    isLoud: true,
  });
});
