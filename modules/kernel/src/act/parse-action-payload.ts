import { parseStored } from '@heynixie/events';
import { z } from 'zod';
import { KERNEL_OP_SCHEMAS } from '../kernel-ops/kernel-op-schemas.ts';
import { STORED_CONTACTS } from '../places/stored-contacts.ts';
import {
  ACTION_DESCRIBED,
  ACTION_EDITED,
  ACTION_RULED,
  ACTION_SETTLED,
  ACTION_STARTED,
} from './constants.ts';
import { STORED_CREDITS } from './stored-credits.ts';

const startedPayload = z.object({
  input: z.unknown(),
  actor: z.object({ id: z.string(), label: z.string() }),
});

const pathPart = z.union([z.string(), z.number()]);

const userEdit = z.object({
  path: z.array(pathPart),
  label: z.string(),
  value: z.json().exactOptional(),
  isPrivate: z.literal(true).exactOptional(),
});

// The input an approval edited the action to, and what the user changed, words and all.
const editedPayload = z.object({ input: z.unknown(), edits: z.array(userEdit) });

// Only the ruling of a place that an attempt found keeps a destination.
const ruledPayload = z.object({
  text: z.string(),
  credits: STORED_CREDITS,
  contacts: STORED_CONTACTS,
  destination: z.object({ kind: z.string(), id: z.string() }).exactOptional(),
});

// A private field keeps its label alone.
const summaryField = z.union([
  z.object({ label: z.string(), value: z.string() }),
  z.object({ label: z.string(), isPrivate: z.literal(true) }),
]);

const describedPayload = z.object({ sentence: z.string(), fields: z.array(summaryField) });

// A routine read keeps no result, and an action whose operation keeps its results to itself holds
// only that.
const settledPayload = z.union([
  z.object({
    result: KERNEL_OP_SCHEMAS.actionResult,

    // The same result with the private words it leaves out.
    opened: KERNEL_OP_SCHEMAS.actionResult.exactOptional(),
  }),
  z.object({ routine: z.literal(true) }),
  z.object({ kept: z.literal('kind') }),
]);

const payloads = {
  [ACTION_STARTED]: startedPayload,
  [ACTION_EDITED]: editedPayload,
  [ACTION_RULED]: ruledPayload,
  [ACTION_DESCRIBED]: describedPayload,
  [ACTION_SETTLED]: settledPayload,
};

export type ActionPayloads = {
  readonly [Kind in keyof typeof payloads]: z.output<(typeof payloads)[Kind]>;
};

const readers: { readonly [Kind in keyof ActionPayloads]: z.ZodType<ActionPayloads[Kind]> } =
  payloads;

// The one reader of the sealed payload of each action event.
export function parseActionPayload<Kind extends keyof ActionPayloads>(
  kind: Kind,
  payload: unknown,
): ActionPayloads[Kind] {
  return parseStored(kind, readers[kind], payload);
}
