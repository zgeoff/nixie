import { expect, test } from 'bun:test';
import { pickNextForgottenPage } from './pick-next-forgotten-page.ts';
import { buildMockMessage } from './test-utils/build-mock-message.ts';

test('it reads back from the first message of a full page still inside what the view shows', () => {
  expect(
    pickNextForgottenPage(
      [
        buildMockMessage({ messageID: 'msg-5', atMs: 50 }),
        buildMockMessage({ messageID: 'msg-6', atMs: 60 }),
      ],
      2,
      10,
    ),
  ).toBe('msg-5');
});

test.each([
  ['a short page', [buildMockMessage({ messageID: 'msg-5', atMs: 50 })], 10],
  [
    'a page that reaches past the oldest shown',
    [buildMockMessage({ atMs: 5 }), buildMockMessage({ atMs: 60 })],
    10,
  ],
  ['an empty page', [], 10],
])('it stops after %s', (_case, page, oldestShownAtMs) => {
  expect(pickNextForgottenPage(page, 2, oldestShownAtMs)).toBeNull();
});
