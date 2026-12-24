import { createECDH, randomBytes } from 'node:crypto';
import invariant from 'tiny-invariant';
import type { Registration } from '../../types.ts';
import { encryptRecord } from './encrypt-record.ts';

// The mark that ends the last record's text. Zeros after it are padding, which the browser drops.
const LAST_RECORD = 2;

// Every push is this long, so its length tells the push service nothing of what waits.
const PADDED_BYTES = 1024;

// Encrypts a push for one browser alone. The key pair and the salt are new for each push.
export function encryptPush(
  text: string,
  keys: Pick<Registration, 'auth' | 'p256dh'>,
): Uint8Array<ArrayBuffer> {
  const sender = createECDH('prime256v1');

  sender.generateKeys();

  const written = Buffer.concat([Buffer.from(text), Uint8Array.of(LAST_RECORD)]);
  const content = Buffer.alloc(PADDED_BYTES);

  invariant(written.length <= PADDED_BYTES, 'a push fits in its one length');

  written.copy(content);

  return encryptRecord(content, keys, { sender, salt: randomBytes(16) });
}
