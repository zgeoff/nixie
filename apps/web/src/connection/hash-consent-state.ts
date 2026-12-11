// The SHA-256 of a consent's state as hex, which is what a passkey tap for the sign-in binds to, so
// the tap holds no state.
export async function hashConsentState(state: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(state));

  return new Uint8Array(digest).toHex();
}
