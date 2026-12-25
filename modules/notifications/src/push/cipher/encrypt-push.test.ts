import { expect, test } from 'bun:test';
import { createTestBrowser } from '../../test-utils/create-test-browser.ts';
import { encryptPush } from './encrypt-push.ts';

test('it gives a body that only the browser with the keys reads', () => {
  const browser = createTestBrowser('https://push.example.test');
  const other = createTestBrowser('https://push.example.test');
  const body = encryptPush('{"text":"nixie has 2 things for you."}', browser.registration.keys);

  expect(browser.readPush(body)).toStrictEqual({ text: 'nixie has 2 things for you.' });
  expect(() => other.readPush(body)).toThrow();
});

test('it gives another body for the same text each time', () => {
  const browser = createTestBrowser('https://push.example.test');
  const first = encryptPush('the same', browser.registration.keys);
  const second = encryptPush('the same', browser.registration.keys);

  expect(first).not.toStrictEqual(second);
});

test('it gives every push the same length, so its size says nothing of what waits', () => {
  const browser = createTestBrowser('https://push.example.test');

  const lengths = ['nixie has 1 thing for you.', 'Nothing waits for you now.', 'x'.repeat(900)].map(
    (text) => encryptPush(text, browser.registration.keys).length,
  );

  expect(new Set(lengths).size).toBe(1);
});

test('it refuses a push that is too long for that length', () => {
  const browser = createTestBrowser('https://push.example.test');

  expect(() => encryptPush('x'.repeat(1024), browser.registration.keys)).toThrow();
});
