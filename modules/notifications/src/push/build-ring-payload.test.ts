import { expect, test } from 'bun:test';
import { buildRingPayload } from './build-ring-payload.ts';

test('it links the ring and says nothing of the call', () => {
  expect(
    buildRingPayload('/threads/orchard?ring=cq4t7w', 'https://nixie.example.org'),
  ).toStrictEqual({
    text: 'nixie is calling',
    link: 'https://nixie.example.org/threads/orchard?ring=cq4t7w',
    isLoud: true,
  });
});

test.each([
  '//elsewhere.example/threads/orchard?ring=cq4t7w',
  String.raw`/\elsewhere.example/threads/orchard?ring=cq4t7w`,
  'https://elsewhere.example/threads/orchard?ring=cq4t7w',
  'data:text/plain,call',
])('it refuses the link %s, which leaves nixie', (link) => {
  expect(() => buildRingPayload(link, 'https://nixie.example.org')).toThrow();
});
