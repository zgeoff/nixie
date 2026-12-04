// What a wrapped secret key is bound to, so a copy moved to another entry or another passkey fails
export function buildWrapperContext(entryID: string, credentialID: string): string {
  return `wrapper:${entryID}:${credentialID}`;
}
