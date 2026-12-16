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
