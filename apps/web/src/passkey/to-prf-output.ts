const prfOutputLength = 32;

// A passkey's PRF result as base64url, the form the web client holds it in, or undefined for no
// result. A result of any other length counts as none: a key derived from it could be guessed.
export function toPRFOutput(source: ArrayBuffer | ArrayBufferView | undefined): string | undefined {
  if (source === undefined || source.byteLength !== prfOutputLength) {
    return undefined;
  }

  const bytes = ArrayBuffer.isView(source)
    ? new Uint8Array(source.buffer, source.byteOffset, source.byteLength)
    : new Uint8Array(source);

  return bytes.toBase64({ alphabet: 'base64url' });
}
