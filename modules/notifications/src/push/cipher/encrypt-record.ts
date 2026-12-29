import { createCipheriv, hkdfSync } from 'node:crypto';
import type { createECDH } from 'node:crypto';
import type { Registration } from '../../types.ts';

const RECORD_BYTES = 4096;

// The most content that a push service's 4096 bytes hold, after the 86 bytes of the header, the 16 of
// the tag and the 1 that marks the last record.
export const MAX_CONTENT_BYTES = RECORD_BYTES - 86 - 16 - 1;

interface Made {
  readonly sender: ReturnType<typeof createECDH>;
  readonly salt: Uint8Array;
}

// The one record of an aes128gcm body, as RFC 8291 says. The content ends with the mark of a last
// record.
export function encryptRecord(
  content: Uint8Array,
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
      cipher.update(content),
      cipher.final(),
      cipher.getAuthTag(),
    ]),
  );
}

function deriveKey(from: Uint8Array, salt: Uint8Array, info: Uint8Array, bytes: number): Buffer {
  return Buffer.from(hkdfSync('sha256', from, salt, info, bytes));
}
