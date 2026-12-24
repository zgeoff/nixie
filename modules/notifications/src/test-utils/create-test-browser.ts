import { createDecipheriv, createECDH, hkdfSync, randomBytes } from 'node:crypto';

// Tells the endpoints of one test process apart.
const made = { count: 0 };

export interface TestBrowserKeys {
  readonly privateKey: Uint8Array;
  readonly auth: Uint8Array;
}

// A browser that registered with a push service that only the test knows. It reads a push as a real
// browser does. Left out, its keys are made up for it.
export function createTestBrowser(pushOrigin: string, keys?: TestBrowserKeys) {
  const pair = createECDH('prime256v1');

  if (keys === undefined) {
    pair.generateKeys();
  } else {
    pair.setPrivateKey(keys.privateKey);
  }

  const auth = keys?.auth ?? randomBytes(16);

  made.count += 1;

  return {
    registration: {
      endpoint: `${pushOrigin}/send/${String(made.count)}`,
      keys: {
        p256dh: pair.getPublicKey().toString('base64url'),
        auth: auth.toString('base64url'),
      },
    },
    readPush: (body: Uint8Array): unknown => JSON.parse(decryptPush(body, pair, auth)),
  };
}

const KEY_LENGTH_AT = 20;
const TAG_BYTES = 16;
const LAST_RECORD = 2;

function decryptPush(
  body: Uint8Array,
  browser: ReturnType<typeof createECDH>,
  auth: Uint8Array,
): string {
  const buffer = Buffer.from(body);
  const salt = buffer.subarray(0, 16);
  const keyEnd = KEY_LENGTH_AT + 1 + buffer.readUInt8(KEY_LENGTH_AT);
  const senderKey = buffer.subarray(KEY_LENGTH_AT + 1, keyEnd);

  const secret = deriveKey(
    browser.computeSecret(senderKey),
    auth,
    Buffer.concat([Buffer.from('WebPush: info\0'), browser.getPublicKey(), senderKey]),
    32,
  );

  const decipher = createDecipheriv(
    'aes-128-gcm',
    deriveKey(secret, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16),
    deriveKey(secret, salt, Buffer.from('Content-Encoding: nonce\0'), 12),
  );

  decipher.setAuthTag(buffer.subarray(-TAG_BYTES));

  const padded = Buffer.concat([
    decipher.update(buffer.subarray(keyEnd, -TAG_BYTES)),
    decipher.final(),
  ]);

  return padded.subarray(0, padded.lastIndexOf(LAST_RECORD)).toString('utf8');
}

function deriveKey(from: Uint8Array, salt: Uint8Array, info: Uint8Array, bytes: number): Buffer {
  return Buffer.from(hkdfSync('sha256', from, salt, info, bytes));
}
