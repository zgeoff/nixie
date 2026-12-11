import { z } from 'zod';
import { choiceSchema } from './choice-schema';
import { tickedPlacesSchema } from './ticked-places-schema';
import {
  vaultAccountSchema,
  vaultUpdateFieldsSchema,
  vaultWriteRequestSchema,
} from './vault-write-request-schema';

// The check a passkey assertion answers, so an assertion for one answer never approves another.
export const challengeForSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('answer'),
    proposalID: z.string().min(1).max(200),
    actionHash: z.string().min(1),
    choice: choiceSchema,
    ruleHash: z.string().optional(),
    trust: z.enum(['read', 'act']).optional(),
    placeHash: z.string().optional(),
    tickedPlaces: tickedPlacesSchema.optional(),
  }),
  z.object({
    kind: z.literal('unknown_outcome'),
    actionID: z.string().min(1).max(200),
    choice: z.literal('retry'),
  }),
  z.object({
    kind: z.literal('place'),
    action: z.enum(['add', 'change', 'remove']),

    // the text of the place for an add, and the place ID for a change or a removal
    target: z.string().min(1).max(500),
    trust: z.enum(['blocked', 'known', 'read', 'act']).optional(),
  }),
  z.object({
    kind: z.literal('admin'),
    action: z.enum(['set_model_key', 'turn_connection_on', 'finish_connection_sign_in']),

    // the stored credential's name, the connection's short ID, or for a sign-in the digest of the
    // consent's state: the key's value and the state itself are never bound
    target: z.string().min(1).max(200),
  }),

  // A change in the vault. The request carries each secret field, and the server binds the tap to a
  // keyed digest of it, so no secret reaches a challenge or a record.
  z.object({ kind: z.literal('vault_write'), request: vaultWriteRequestSchema }),

  // A call on a locked vault secret, or on the vault's lock key pair, which always takes a fresh
  // tap. An answer names its proposal and hash, and a resume its action, so a tap opens no other.
  // set_up and recovery_code name no entry: the server binds each to the lock key pair it returns.
  z
    .object({
      kind: z.literal('locked_answer'),
      account: vaultAccountSchema.optional(),
      op: z.enum([
        'unlock',
        'reveal',
        'update',
        'forget',
        'answer',
        'resume',
        'set_up',
        'recovery_code',
      ]),
      fields: vaultUpdateFieldsSchema.optional(),
      proposalID: z.string().min(1).max(200).optional(),
      actionHash: z.string().min(1).optional(),
      actionID: z.string().min(1).max(200).optional(),
    })
    .refine(isLockedAnswerComplete, { message: 'The op needs its own fields' }),
  z.object({ kind: z.literal('register') }),
  z.object({ kind: z.literal('revoke'), passkeyID: z.string().min(1).max(200) }),
]);

interface LockedAnswerFields {
  readonly op: string;
  readonly account?: string | undefined;
  readonly proposalID?: string | undefined;
  readonly actionHash?: string | undefined;
  readonly actionID?: string | undefined;
}

function isLockedAnswerComplete(fields: LockedAnswerFields): boolean {
  if (fields.op === 'answer') {
    return fields.proposalID !== undefined && fields.actionHash !== undefined;
  }

  if (fields.op === 'resume') {
    return fields.actionID !== undefined;
  }

  if (fields.op === 'set_up' || fields.op === 'recovery_code') {
    return true;
  }

  return fields.account !== undefined;
}
