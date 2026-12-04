import type { ContractInputs } from '@heynixie/contract';

type RequestedCheck = ContractInputs['passkeys']['challenge']['for'];

// What a client asks a tap for. A change in the vault carries its request, with the secret fields.
export type RequestedChallengeFor = RequestedCheck;

// The check a tap binds to, as the challenge, the window and the audit record hold it. A change in
// the vault is bound by a keyed digest of its request, so no secret and no label sits in memory or
// in a record.
export type ChallengeFor =
  | Exclude<RequestedCheck, { kind: 'vault_write' }>
  | { readonly kind: 'vault_write'; readonly op: string; readonly digest: string };

export type Assertion = NonNullable<ContractInputs['approvals']['answerProposal']['passkey']>;
