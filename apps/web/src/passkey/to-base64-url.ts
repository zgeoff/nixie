// The bytes of a WebAuthn extension result as base64url, the form the web client holds a PRF output in
export function toBase64URL(source: ArrayBuffer | ArrayBufferView): string {
  const bytes = ArrayBuffer.isView(source)
    ? new Uint8Array(source.buffer, source.byteOffset, source.byteLength)
    : new Uint8Array(source);

  return bytes.toBase64({ alphabet: 'base64url' });
}
