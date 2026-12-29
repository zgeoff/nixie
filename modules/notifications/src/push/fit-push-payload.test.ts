import { expect, test } from 'bun:test';
import { createTestBrowser } from '../test-utils/create-test-browser.ts';
import { encryptPush } from './cipher/encrypt-push.ts';
import { fitPushPayload } from './fit-push-payload.ts';

test('it leaves a payload that fits one push as it is', () => {
  const payload = { text: 'Water the tomatoes', link: 'https://nixie.example.org/', isLoud: true };

  expect(fitPushPayload(payload)).toStrictEqual(payload);
});

test.each([
  { kind: 'plain', text: 'a'.repeat(5000) },
  { kind: 'multibyte', text: 'é🌱'.repeat(2000) },
  { kind: 'escaped', text: '"\n\\\u0001'.repeat(1000) },
])('it cuts $kind text so that the whole push is at most 4096 bytes', (row) => {
  const browser = createTestBrowser('https://push.example.org');

  const fitted = fitPushPayload({
    text: row.text,
    link: 'https://nixie.example.org/approvals',
    isLoud: true,
  });

  const body = encryptPush(JSON.stringify(fitted), browser.registration.keys);

  // The most a push service takes, filled to within one character.
  expect(body.byteLength).toBeWithin(4080, 4097);
});

test('it keeps whole characters, and marks where it cut', () => {
  const fitted = fitPushPayload({
    text: '🌱'.repeat(2000),
    link: 'https://nixie.example.org/approvals',
    isLoud: false,
  });

  expect(fitted.text).toMatch(/^(?<seedlings>🌱)+…$/u);
});
