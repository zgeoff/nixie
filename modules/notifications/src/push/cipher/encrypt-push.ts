import { createCipheriv, createECDH, hkdfSync, randomBytes } from 'node:crypto';
import type { Registration } from '../../types.ts';

const RECORD_BYTES = 4096;

// The mark that ends the last record's text.
const LAST_RECORD = Uint8Array.of(2);

// Encrypts a push for one browser alone, as RFC 8291 says, in the one record of an aes128gcm body.
// The key pair and the salt are new for each push.
export function encryptPush(
  text: string,
  keys: Pick<Registration, 'auth' | 'p256dh'>,
): Uint8Array<ArrayBuffer> {
  const sender = createECDH('prime256v1');

  sender.generateKeys();

  return encryptRecord(text, keys, { sender, salt: randomBytes(16) });
}

interface Made {
  readonly sender: ReturnType<typeof createECDH>;
  readonly salt: Uint8Array;
}

export function encryptRecord(
  text: string,
  keys: Pick<Registration, 'auth' | 'p256dh'>,
  made: Made,
): Uint8Array<ArrayBuffer> {
  const browserKey = Buffer.from(keys.p256dh, 'base64url');
  const senderKey = made.sender.getPublicKey();

  const secret = deriveKey(
    made.sender.computeSecret(browserKey),
    Buffer.from(keys.auth, 'base64url'),
    Buffer.concat([Buffer.from('WebPush: info\0'), browserKey, senderKey]),
    32,
  );

  const contentKey = deriveKey(secret, made.salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = deriveKey(secret, made.salt, Buffer.from('Content-Encoding: nonce\0'), 12);
  const cipher = createCipheriv('aes-128-gcm', contentKey, nonce);
  const head = Buffer.alloc(5);

  head.writeUInt32BE(RECORD_BYTES);
  head.writeUInt8(senderKey.length, 4);

  return new Uint8Array(
    Buffer.concat([
      made.salt,
      head,
      senderKey,
      cipher.update(text, 'utf8'),
      cipher.update(LAST_RECORD),
      cipher.final(),
      cipher.getAuthTag(),
    ]),
  );
}

function deriveKey(from: Uint8Array, salt: Uint8Array, info: Uint8Array, bytes: number): Buffer {
  return Buffer.from(hkdfSync('sha256', from, salt, info, bytes));
}
