import type { ContractInputs } from '@heynixie/contract';

type RequestedCheck = ContractInputs['passkeys']['challenge']['for'];

// What a client asks a tap for. A change in the vault carries its request, with the secret fields.
export type RequestedChallengeFor = RequestedCheck;

// The check a tap binds to, as the challenge, the window and the audit record hold it. A change in
// the vault is bound by a keyed digest of its request, so no secret and no label sits in memory or
// in a record.
export type ChallengeFor =
  | {
      readonly kind: 'client_lock';
      readonly generation: number;
      readonly operation: 'unlock' | 'configure';
      readonly idleMs: number | null;
    }
  | Exclude<RequestedCheck, { kind: 'vault_write' | 'locked_answer' | 'register' }>
  | {
      readonly kind: 'register';

      // The digest of the lock public key that the challenge returned, so the passkey that the tap
      // allows gets a lock copy only for that lock key pair. Absent where the challenge returned
      // none. The server sets it, never the client.
      readonly lockKey?: string;
    }
  | { readonly kind: 'vault_write'; readonly op: string; readonly digest: string }
  | {
      readonly kind: 'locked_answer';

      // absent for the ops answer and resume, which name a proposal or an action
      readonly account?: string;
      readonly op: Extract<RequestedCheck, { kind: 'locked_answer' }>['op'];

      // the proposal and the action hash that an answer opens, and the action that a resume opens
      readonly proposalID?: string;
      readonly actionHash?: string;
      readonly actionID?: string;

      // the keyed digest of the fields that an update names; absent for every other op
      readonly digest?: string;

      // The lock key pair that the challenge of a set_up or a recovery_code returned: the digest of
      // its public key, and for a recovery_code the key store ID of its recovery copy. Null where
      // the vault had none, and absent for every other op. The server sets both, never the client.
      readonly lockKey?: string | null;
      readonly recoveryKeyID?: string | null;
    };

export type Assertion = NonNullable<ContractInputs['approvals']['answerProposal']['passkey']>;
