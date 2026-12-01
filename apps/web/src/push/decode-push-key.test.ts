import { expect, test } from 'bun:test';
import { decodePushKey } from './decode-push-key';

test('it decodes base64url text that holds the url-safe characters', () => {
  expect(decodePushKey('-_8')).toStrictEqual(new Uint8Array([0xfb, 0xff]));
});
