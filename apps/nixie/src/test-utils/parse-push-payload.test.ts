import { expect, test } from 'bun:test';
import { parsePushPayload } from './parse-push-payload.ts';

test('it refuses a push that holds a key it does not know', () => {
  expect(() =>
    parsePushPayload({
      text: 'Water the tomatoes',
      link: 'https://nixie.example/approvals',
      isLoud: true,
      title: 'Garden notes',
    }),
  ).toThrow();
});
