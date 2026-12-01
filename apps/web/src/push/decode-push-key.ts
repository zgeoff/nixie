// The VAPID public key reaches the browser as base64url text, and the push manager takes its bytes.
export function decodePushKey(text: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.fromBase64(text, { alphabet: 'base64url' });
}
