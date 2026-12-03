import { createDecipheriv, hkdfSync } from 'node:crypto';
import type { createECDH } from 'node:crypto';
import { z } from 'zod';

const recordHeaderBytes = 21;
const tagBytes = 16;
const paddingDelimiter = 2;

// Reads the text of a push notice the way a browser does: it decrypts the body of the push request
// with the browser's key pair and auth secret.
export function readPushNoticeText(
  body: Uint8Array,
  browser: ReturnType<typeof createECDH>,
  auth: Uint8Array,
): string {
  const buffer = Buffer.from(body);
  const salt = buffer.subarray(0, 16);
  const keyEnd = recordHeaderBytes + buffer.readUInt8(recordHeaderBytes - 1);
  const serverKey = buffer.subarray(recordHeaderBytes, keyEnd);
  const encrypted = buffer.subarray(keyEnd, -tagBytes);
  const tag = buffer.subarray(-tagBytes);

  const keyInfo = Buffer.concat([
    Buffer.from('WebPush: info\0'),
    browser.getPublicKey(),
    serverKey,
  ]);

  const secret = Buffer.from(
    hkdfSync('sha256', browser.computeSecret(serverKey), auth, keyInfo, 32),
  );

  const contentKey = Buffer.from(
    hkdfSync('sha256', secret, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16),
  );

  const nonce = Buffer.from(
    hkdfSync('sha256', secret, salt, Buffer.from('Content-Encoding: nonce\0'), 12),
  );

  const decipher = createDecipheriv('aes-128-gcm', contentKey, nonce);

  decipher.setAuthTag(tag);

  const padded = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  const json = padded.subarray(0, padded.lastIndexOf(paddingDelimiter)).toString('utf8');

  return z.object({ text: z.string() }).parse(JSON.parse(json)).text;
}
