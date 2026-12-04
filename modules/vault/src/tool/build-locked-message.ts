// The sentence of the refusal for an entry that only a passkey's PRF output opens
export function buildLockedMessage(account: string): string {
  return `${account} is locked, so you cannot sign in with it or rotate its password. Ask the user to unlock it in the vault`;
}
