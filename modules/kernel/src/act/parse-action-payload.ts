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

const startedPayload = z.object({
  input: z.unknown(),
  actor: z.object({ id: z.string(), label: z.string() }),
});

const editedPayload = z.object({ input: z.unknown() });

const credit = z.object({
  item: z.object({ type: z.string(), id: z.string() }),
  version: z.number(),
});

const foundPlace = z.object({ kind: z.string(), id: z.string() });

// Only the ruling of a place that an attempt found keeps a destination. One that can't be read is null,
// so the ruling still counts as one of a found place.
const ruledPayload = z.object({
  text: z.string(),
  credits: z.array(credit),
  contacts: STORED_CONTACTS,
  destination: z.union([foundPlace, z.unknown().transform(() => null)]).optional(),
});

const summaryField = z.object({ label: z.string(), value: z.string() });
const describedPayload = z.object({ sentence: z.string(), fields: z.array(summaryField) });

// A routine read keeps no result, and an action whose operation keeps its results to itself holds
// only that.
const settledPayload = z.union([
  z.object({ result: KERNEL_OP_SCHEMAS.actionResult }),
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
