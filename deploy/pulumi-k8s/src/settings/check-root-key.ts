const ROOT_KEY_BYTES = 32;

// The root key in the one form of base64 that Kubernetes takes. nixie refuses a key of another
// length, and here the refusal comes before anything is made.
export function checkRootKey(rootKey: string): string {
  const bytes = Buffer.from(rootKey, 'base64');

  if (bytes.byteLength !== ROOT_KEY_BYTES) {
    throw new Error(
      `rootKey must be ${String(ROOT_KEY_BYTES)} bytes in base64, such as openssl rand -base64 ${String(ROOT_KEY_BYTES)} prints`,
    );
  }

  return bytes.toString('base64');
}
