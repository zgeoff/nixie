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
    action: z.enum(['set_model_key', 'turn_connection_off', 'turn_connection_on']),

    // the stored credential's name, or the connection's short ID: the key's value is never bound
    target: z.string().min(1).max(200),
  }),

  // A change in the vault. The request carries each secret field, and the server binds the tap to a
  // keyed digest of it, so no secret reaches a challenge or a record.
  z.object({ kind: z.literal('vault_write'), request: vaultWriteRequestSchema }),

  // A call that reads or changes a locked vault secret, or reveals one. It always takes a fresh tap,
  // whatever window is open, and its challenge carries the PRF input. An update names its fields,
  // and the server binds the tap to a keyed digest of them, so no new password sits in a challenge.
  z.object({
    kind: z.literal('locked_answer'),
    account: vaultAccountSchema,
    op: z.enum(['lock', 'add_passkey', 'unlock', 'reveal', 'update']),
    fields: vaultUpdateFieldsSchema.optional(),
  }),
  z.object({ kind: z.literal('register') }),
  z.object({ kind: z.literal('revoke'), passkeyID: z.string().min(1).max(200) }),
]);
