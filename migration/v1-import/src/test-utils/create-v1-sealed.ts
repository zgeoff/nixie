import { createV1Key } from './create-v1-key.ts';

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

// Seals the synthetic content of one record under a key of its own, in v1's format.
export async function createV1Sealed(options: V1SealedOptions): Promise<V1Sealed> {
  const key = await createV1Key(options.deploymentKeyText);

  const parts: Uint8Array[] = [];

  for (const [index, part] of options.parts.entries()) {
    const place = index === 0 ? options.keyID : `${options.keyID}#${String(index - 1)}`;
    const isBound = typeof part === 'object' && 'additionalData' in part;

    const sealed = await (isBound
      ? key.seal(part.additionalData, part.text)
      : key.seal(place, part));

    parts.push(sealed);
  }

  const [content, ...attachments] = parts;

  if (content === undefined) {
    throw new Error('seal at least the content part');
  }

  return { wrapped: key.wrapped, content, attachments };
}
