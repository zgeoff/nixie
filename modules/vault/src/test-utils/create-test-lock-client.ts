interface PasskeyWrap {
  // the passkey's PRF output on the vault salt, and the vault salt, each as base64url
  readonly prfOutput: string;
  readonly salt: string;
  readonly credentialID: string;
}

interface RecoveryWrap {
  // the 32 bytes of the recovery code
  readonly code: Uint8Array<ArrayBuffer>;
  readonly salt: string;
}

export interface TestLockClient {
  // the lock public key in the SubjectPublicKeyInfo form, as base64url
  readonly publicKey: string;
  readonly wrapCopy: (wrap: PasskeyWrap) => Promise<string>;
  readonly wrapRecoveryCopy: (wrap: RecoveryWrap) => Promise<string>;

  // open a wrapped value and return the private key in the PKCS8 form as base64url, the form the
  // web client compares it in
  readonly openCopy: (wrapped: string, wrap: PasskeyWrap) => Promise<string>;
  readonly openRecoveryCopy: (wrapped: string, wrap: RecoveryWrap) => Promise<string>;

  // the private key in the PKCS8 form as base64url, for a test that checks what a wrap holds
  readonly privateKey: string;

  // Open an entry key that the server sealed to the public key, and return its 32 raw bytes as
  // base64url, the form an opening call sends. The private key is the PKCS8 form that an opened
  // copy returned, so a test opens an entry only with a key it got from a wrapped copy.
  readonly openEntryKey: (sealed: string, privateKey: string) => Promise<string>;
}

// Plays the web client's side of the lock key pair for a server test. It wraps the private key in
// the envelope the server stores and never opens: a 12-byte IV, then the AES-256-GCM ciphertext and
// tag of the PKCS8 key, under an HKDF-SHA256 key salted with the vault salt.
export async function createTestLockClient(): Promise<TestLockClient> {
  const pair = await crypto.subtle.generateKey(
    {
      name: 'RSA-OAEP',
      modulusLength: 3072,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['encrypt', 'decrypt'],
  );

  const spki = await crypto.subtle.exportKey('spki', pair.publicKey);
  const exported = await crypto.subtle.exportKey('pkcs8', pair.privateKey);

  const pkcs8 = new Uint8Array(exported);

  return {
    publicKey: toBase64URL(new Uint8Array(spki)),
    privateKey: toBase64URL(pkcs8),
    wrapCopy: async (wrap) => {
      const key = await derivePasskeyKey(wrap);

      return seal(key, wrap.credentialID, pkcs8);
    },
    wrapRecoveryCopy: async (wrap) => {
      const key = await deriveRecoveryKey(wrap);

      return seal(key, 'recovery', pkcs8);
    },
    openCopy: async (wrapped, wrap) => {
      const key = await derivePasskeyKey(wrap);

      return open(key, wrap.credentialID, wrapped);
    },
    openRecoveryCopy: async (wrapped, wrap) => {
      const key = await deriveRecoveryKey(wrap);

      return open(key, 'recovery', wrapped);
    },
    openEntryKey: async (sealed, privateKey) => {
      const opener = await crypto.subtle.importKey(
        'pkcs8',
        fromBase64URL(privateKey),
        { name: 'RSA-OAEP', hash: 'SHA-256' },
        false,
        ['decrypt'],
      );

      const raw = await crypto.subtle.decrypt({ name: 'RSA-OAEP' }, opener, fromBase64URL(sealed));

      return toBase64URL(new Uint8Array(raw));
    },
  };
}

function toBase64URL(bytes: Uint8Array): string {
  return bytes.toBase64({ alphabet: 'base64url', omitPadding: true });
}

function derivePasskeyKey(wrap: PasskeyWrap): Promise<CryptoKey> {
  return deriveKey(fromBase64URL(wrap.prfOutput), wrap.salt, 'nixie vault lock copy');
}

async function deriveKey(
  material: Uint8Array<ArrayBuffer>,
  salt: string,
  info: string,
): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', material, 'HKDF', false, ['deriveKey']);

  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: fromBase64URL(salt),
      info: new TextEncoder().encode(info),
    },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

function fromBase64URL(text: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.fromBase64(text, { alphabet: 'base64url' });
}

const ivBytes = 12;

async function seal(
  key: CryptoKey,
  bound: string,
  plain: Uint8Array<ArrayBuffer>,
): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(ivBytes));

  const sealed = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(bound) },
    key,
    plain,
  );

  const bytes = new Uint8Array(ivBytes + sealed.byteLength);

  bytes.set(iv);
  bytes.set(new Uint8Array(sealed), ivBytes);

  return toBase64URL(bytes);
}

function deriveRecoveryKey(wrap: RecoveryWrap): Promise<CryptoKey> {
  return deriveKey(wrap.code, wrap.salt, 'nixie vault recovery');
}

async function open(key: CryptoKey, bound: string, wrapped: string): Promise<string> {
  const bytes = fromBase64URL(wrapped);

  const plain = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: bytes.subarray(0, ivBytes),
      additionalData: new TextEncoder().encode(bound),
    },
    key,
    bytes.subarray(ivBytes),
  );

  return toBase64URL(new Uint8Array(plain));
}
