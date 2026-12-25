interface BoundPart {
  readonly text: string;
  readonly additionalData: string;
}

export interface V1SealedOptions {
  readonly deploymentKeyText: string;
  readonly keyID: string;

  // The first part is the record's content, sealed under the key ID. Each later part is an
  // attachment, sealed under `<keyID>#<position>` from position 0. A part of a feature's own table
  // names what v1 bound it to.
  readonly parts: readonly (string | Uint8Array | BoundPart)[];
}

export interface V1Sealed {
  readonly wrapped: Uint8Array;
  readonly content: Uint8Array;
  readonly attachments: readonly Uint8Array[];
}

// Seals synthetic content in v1's format, written from v1's documented sealing rules, so unit tests
// need no v1 code.
export async function createV1Sealed(options: V1SealedOptions): Promise<V1Sealed> {
  const deploymentKey = await crypto.subtle.importKey(
    'raw',
    Buffer.from(options.deploymentKeyText, 'base64'),
    'AES-KW',
    false,
    ['wrapKey'],
  );

  const dataKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, [
    'encrypt',
  ]);

  const wrappedBuffer = await crypto.subtle.wrapKey('raw', dataKey, deploymentKey, 'AES-KW');

  const parts: Uint8Array[] = [];

  for (const [index, part] of options.parts.entries()) {
    const place = index === 0 ? options.keyID : `${options.keyID}#${String(index - 1)}`;
    const isBound = typeof part === 'object' && 'additionalData' in part;

    const sealed = await (isBound
      ? createSealedPart(dataKey, part.additionalData, part.text)
      : createSealedPart(dataKey, place, part));

    parts.push(sealed);
  }

  const [content, ...attachments] = parts;

  if (content === undefined) {
    throw new Error('seal at least the content part');
  }

  return { wrapped: new Uint8Array(wrappedBuffer), content, attachments };
}

async function createSealedPart(
  dataKey: CryptoKey,
  additionalData: string,
  part: string | Uint8Array,
): Promise<Uint8Array> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = typeof part === 'string' ? new TextEncoder().encode(part) : new Uint8Array(part);

  const sealed = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(additionalData) },
    dataKey,
    plain,
  );

  return new Uint8Array([...iv, ...new Uint8Array(sealed)]);
}
