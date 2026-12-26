// v1 seals a record's content with AES-GCM under one data key per record: 12 bytes of IV, then the
// ciphertext and tag. The additional data is the key ID for the content, and `<keyID>#<position>`
// for each attachment. The data key is stored wrapped with AES-KW under the deployment key.
type Opened =
  | { readonly kind: 'open'; readonly bytes: Uint8Array }
  | { readonly kind: 'unreadable' };

export interface SealedOpener {
  // Unwraps the data key once per key ID. A key that does not unwrap reads as unreadable.
  readonly open: (
    keyID: string,
    wrapped: Uint8Array,
    sealed: Uint8Array,
    additionalData: string,
  ) => Promise<Opened>;

  // Opens a value that v1's vault kept as a key of its own: the wrapped bytes are the value itself,
  // beside the key ID and the column that it belongs to.
  readonly openKept: (keyID: string, wrapped: Uint8Array, column: string) => Promise<Opened>;
}

const ivLength = 12;

export function createSealedOpener(deploymentKey: CryptoKey): SealedOpener {
  const dataKeys = new Map<string, Promise<CryptoKey | null>>();

  const readDataKey = (keyID: string, wrapped: Uint8Array): Promise<CryptoKey | null> => {
    const cached = dataKeys.get(keyID) ?? readUnwrappedKey(deploymentKey, wrapped);

    dataKeys.set(keyID, cached);

    return cached;
  };

  return {
    open: async (keyID, wrapped, sealed, additionalData) => {
      const dataKey = await readDataKey(keyID, wrapped);

      if (dataKey === null || sealed.length <= ivLength) {
        return { kind: 'unreadable' };
      }

      try {
        const plain = await crypto.subtle.decrypt(
          {
            name: 'AES-GCM',
            iv: toBuffer(sealed.subarray(0, ivLength)),
            additionalData: new TextEncoder().encode(additionalData),
          },
          dataKey,
          toBuffer(sealed.subarray(ivLength)),
        );

        return { kind: 'open', bytes: new Uint8Array(plain) };
      } catch {
        return { kind: 'unreadable' };
      }
    },
    openKept: async (keyID, wrapped, column) => {
      try {
        // v1 kept the value as an HMAC key, the one kind that takes bytes of any length.
        const holder = await crypto.subtle.unwrapKey(
          'raw',
          toBuffer(wrapped),
          deploymentKey,
          'AES-KW',
          { name: 'HMAC', hash: 'SHA-256' },
          true,
          ['sign'],
        );

        const raw = await crypto.subtle.exportKey('raw', holder);

        const bytes = pickKeptBytes(new Uint8Array(raw), `${keyID}:${column}`);

        return bytes === null ? { kind: 'unreadable' } : { kind: 'open', bytes };
      } catch {
        return { kind: 'unreadable' };
      }
    },
  };
}

// Returns null for a key that is not base64 of 32 bytes.
export function readDeploymentKey(text: string): Promise<CryptoKey | null> {
  const bytes = Buffer.from(text.trim(), 'base64');

  if (bytes.length !== 32) {
    return Promise.resolve(null);
  }

  return crypto.subtle.importKey('raw', toBuffer(bytes), 'AES-KW', false, ['unwrapKey']);
}

async function readUnwrappedKey(
  deploymentKey: CryptoKey,
  wrapped: Uint8Array,
): Promise<CryptoKey | null> {
  try {
    return await crypto.subtle.unwrapKey(
      'raw',
      toBuffer(wrapped),
      deploymentKey,
      'AES-KW',
      { name: 'AES-GCM' },
      false,
      ['decrypt'],
    );
  } catch {
    return null;
  }
}

function toBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new ArrayBuffer(bytes.byteLength);

  new Uint8Array(copy).set(bytes);

  return copy;
}

const LENGTHS_BYTES = 8;

// The value after its two lengths and its header, or null when it was packed for another key or
// column, or is cut short. The padding after it stays out.
function pickKeptBytes(packed: Uint8Array, header: string): Uint8Array | null {
  if (packed.length < LENGTHS_BYTES) {
    return null;
  }

  const lengths = new DataView(packed.buffer, packed.byteOffset, LENGTHS_BYTES);

  const start = LENGTHS_BYTES + lengths.getUint32(0);
  const end = start + lengths.getUint32(4);

  const found = new TextDecoder().decode(packed.subarray(LENGTHS_BYTES, start));

  return end <= packed.length && found === header ? packed.slice(start, end) : null;
}
