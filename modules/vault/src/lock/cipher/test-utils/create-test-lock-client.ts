import {
  constants,
  createCipheriv,
  createDecipheriv,
  createHash,
  generateKeyPairSync,
  hkdfSync,
  privateDecrypt,
} from 'node:crypto';

// Whoever can open a copy of the private half. A passkey's ID stands for what it derives.
type CopyHolder =
  | { readonly kind: 'passkey'; readonly passkeyID: string }
  | { readonly kind: 'recovery'; readonly code: string | Uint8Array };

export interface TestLockClient {
  // SubjectPublicKeyInfo, as base64url
  readonly publicKey: string;
  readonly publicKeyDigest: string;

  // PKCS8, which no call of nixie's takes
  readonly privateKey: Uint8Array;

  // Encrypts a private half for one holder.
  readonly sealCopy: (privateKey: Uint8Array, holder: CopyHolder, salt: string) => string;

  // The private half from a copy, or null for another holder, code or salt.
  readonly openCopy: (copy: string, holder: CopyHolder, salt: string) => Uint8Array | null;

  // The key of one lock as base64url, or null when the private half doesn't open it.
  readonly openSealedKey: (sealedKey: string, privateKey: Uint8Array) => string | null;
}

const IV_BYTES = 12;
const TAG_BYTES = 16;

// The browser's half of the locks: its own key pair, in the formats that the web client writes. Up
// to 4 clients created in a row have different pairs, and then the pairs come round again.
export function createTestLockClient(modulusBits = 3072): TestLockClient {
  const pair = takeKeyPair(modulusBits);

  return {
    publicKey: pair.publicKey.toString('base64url'),
    publicKeyDigest: createHash('sha256').update(pair.publicKey).digest('base64url'),
    privateKey: pair.privateKey,
    sealCopy: (privateKey, holder, salt) => {
      const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
      const key = deriveWrapKey(holder, salt);
      const cipher = createCipheriv('aes-256-gcm', key, iv).setAAD(buildBound(holder));
      const parts = [iv, cipher.update(privateKey), cipher.final(), cipher.getAuthTag()];

      return Buffer.concat(parts).toString('base64url');
    },
    openCopy: (copy, holder, salt) => {
      const bytes = Buffer.from(copy, 'base64url');
      const key = deriveWrapKey(holder, salt);

      try {
        const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, IV_BYTES))
          .setAAD(buildBound(holder))
          .setAuthTag(bytes.subarray(-TAG_BYTES));

        const opened = decipher.update(bytes.subarray(IV_BYTES, -TAG_BYTES));

        return Buffer.concat([opened, decipher.final()]);
      } catch {
        return null;
      }
    },
    openSealedKey: (sealedKey, privateKey) => {
      const opener = {
        key: Buffer.from(privateKey),
        format: 'der',
        type: 'pkcs8',
        padding: constants.RSA_PKCS1_OAEP_PADDING,
        oaepHash: 'sha256',
      } as const;

      try {
        return privateDecrypt(opener, Buffer.from(sealedKey, 'base64url')).toString('base64url');
      } catch {
        return null;
      }
    },
  };
}

interface KeyPair {
  readonly publicKey: Buffer;
  readonly privateKey: Buffer;
}

// More than the clients that any one test creates.
const PAIRS_PER_SIZE = 4;

// The pairs made so far for each key size. Making one takes longer than the rest of a test.
const pairs = new Map<number, KeyPair[]>();

function takeKeyPair(modulusBits: number): KeyPair {
  const made = pairs.get(modulusBits) ?? [];
  const oldest = made.length < PAIRS_PER_SIZE ? undefined : made.shift();
  const pair = oldest ?? createKeyPair(modulusBits);

  made.push(pair);
  pairs.set(modulusBits, made);

  return pair;
}

function createKeyPair(modulusBits: number): KeyPair {
  return generateKeyPairSync('rsa', {
    modulusLength: modulusBits,
    publicKeyEncoding: { type: 'spki', format: 'der' },
    privateKeyEncoding: { type: 'pkcs8', format: 'der' },
  });
}

function deriveWrapKey(holder: CopyHolder, salt: string): Uint8Array {
  const material = holder.kind === 'passkey' ? holder.passkeyID : holder.code;
  const info = holder.kind === 'passkey' ? 'nixie vault lock copy' : 'nixie vault recovery';

  return new Uint8Array(
    hkdfSync('sha256', Buffer.from(material), Buffer.from(salt, 'base64url'), info, 32),
  );
}

function buildBound(holder: CopyHolder): Uint8Array {
  const text = holder.kind === 'passkey' ? holder.passkeyID : 'recovery';

  return Buffer.from(text);
}
