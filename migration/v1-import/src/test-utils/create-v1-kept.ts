export interface V1KeptOptions {
  readonly deploymentKeyText: string;
  readonly keyID: string;

  // What v1 packed the value for, such as 'label' or 'secret'.
  readonly column: string;
  readonly value: string;
}

// A value as v1's vault kept it in keys.db: packed with its key ID and its column, then wrapped under
// the deployment key as if it were a key.
export async function createV1Kept(options: V1KeptOptions): Promise<Uint8Array> {
  const deploymentKey = await crypto.subtle.importKey(
    'raw',
    Buffer.from(options.deploymentKeyText, 'base64'),
    'AES-KW',
    false,
    ['wrapKey'],
  );

  const holder = await crypto.subtle.importKey(
    'raw',
    buildPacked(`${options.keyID}:${options.column}`, options.value),
    { name: 'HMAC', hash: 'SHA-256' },
    true,
    ['sign'],
  );

  const wrapped = await crypto.subtle.wrapKey('raw', holder, deploymentKey, 'AES-KW');

  return new Uint8Array(wrapped);
}

const LENGTHS_BYTES = 8;

// The two lengths, the header and the value, padded to the 8-byte blocks that AES-KW needs.
function buildPacked(headerText: string, valueText: string): ArrayBuffer {
  const header = new TextEncoder().encode(headerText);
  const value = new TextEncoder().encode(valueText);

  const used = LENGTHS_BYTES + header.length + value.length;
  const padded = Math.max(16, Math.ceil(used / 8) * 8);

  const packed = new Uint8Array(new ArrayBuffer(padded));
  const lengths = new DataView(packed.buffer);

  lengths.setUint32(0, header.length);
  lengths.setUint32(4, value.length);
  packed.set(header, LENGTHS_BYTES);
  packed.set(value, LENGTHS_BYTES + header.length);

  return packed.buffer;
}
