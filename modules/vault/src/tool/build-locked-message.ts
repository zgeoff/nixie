// The sentence of the refusal for an entry that only a passkey's PRF output opens, when the attempt
// holds no key for it
export function buildLockedMessage(account: string): string {
  return `${account} is locked, and this attempt holds no key for it, so nothing was filled. It needs the user's fresh tap, which the user gives in the approvals. Ask again`;
}
