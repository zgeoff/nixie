const LENGTH = 32;

// What a passkey derived, as bytes. null for no result, and for one of another length, because a key
// made from it could be guessed.
export function toDerivedKey(
  result: ArrayBuffer | ArrayBufferView | undefined,
): Uint8Array<ArrayBuffer> | null {
  if (result?.byteLength !== LENGTH) {
    return null;
  }

  return ArrayBuffer.isView(result)
    ? new Uint8Array(result.buffer, result.byteOffset, result.byteLength).slice()
    : new Uint8Array(result);
}
