import { createECDH, randomBytes } from 'node:crypto';
import type { Registration } from '../../types.ts';
import { encryptRecord } from './encrypt-record.ts';

// The mark that ends the text of the last record.
const LAST_RECORD = 2;

// Encrypts a push for one browser alone. The key pair and the salt are new for each push.
export function encryptPush(
  text: string,
  keys: Pick<Registration, 'auth' | 'p256dh'>,
): Uint8Array<ArrayBuffer> {
  const sender = createECDH('prime256v1');

  sender.generateKeys();

  const content = Buffer.concat([Buffer.from(text), Uint8Array.of(LAST_RECORD)]);

  return encryptRecord(content, keys, { sender, salt: randomBytes(16) });
}
