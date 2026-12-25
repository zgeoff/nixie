import { expect, test } from 'bun:test';
import { parsePushPayload } from './parse-push-payload.ts';

test('it refuses a push that names what waits', () => {
  expect(() =>
    parsePushPayload({
      text: 'nixie has 1 thing for you.',
      link: 'https://nixie.example/approvals',
      isLoud: true,
      title: 'Garden notes',
    }),
  ).toThrow();
});
