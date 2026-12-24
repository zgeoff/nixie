import { expect, test } from 'bun:test';
import { createECDH } from 'node:crypto';
import { createTestBrowser } from '../../test-utils/create-test-browser.ts';
import { encryptPush, encryptRecord } from './encrypt-push.ts';

test('#encryptRecord gives the body of the example in RFC 8291', () => {
  const sender = createECDH('prime256v1');

  sender.setPrivateKey(Buffer.from('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', 'base64url'));

  const body = encryptRecord(
    'When I grow up, I want to be a watermelon',
    {
      p256dh:
        'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
      auth: 'BTBZMqHH6r4Tts7J_aSIgg',
    },
    { sender, salt: Buffer.from('DGv6ra1nlYgDCS1FRnbzlw', 'base64url') },
  );

  expect(Buffer.from(body).toString('base64url')).toBe(
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
  );
});

test('#encryptPush gives a body that only the browser with the keys reads', () => {
  const browser = createTestBrowser('https://push.example.test');
  const other = createTestBrowser('https://push.example.test');
  const body = encryptPush('{"text":"nixie has 2 things for you."}', browser.registration.keys);

  expect(browser.readPush(body)).toStrictEqual({ text: 'nixie has 2 things for you.' });
  expect(() => other.readPush(body)).toThrow();
});

test('#encryptPush gives another body for the same text each time', () => {
  const browser = createTestBrowser('https://push.example.test');
  const first = encryptPush('the same', browser.registration.keys);
  const second = encryptPush('the same', browser.registration.keys);

  expect(first).not.toStrictEqual(second);
});
