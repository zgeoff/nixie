import { z } from 'zod';

// What let a purchase through: a rule that allows it, the user's answer on an approval card, or a
// rule's lift, which only a record written before lifts went can hold.
export const allowedBySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('rule'), rule: z.string(), revision: z.int() }),
  z.object({ kind: z.literal('approval'), approval: z.string() }),
  z.object({ kind: z.literal('lift') }),
]);

export type AllowedBy = z.output<typeof allowedBySchema>;

// where the purchase came from: the conversation, or a task by its ID
export const purchaseOriginSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('conversation') }),
  z.object({ kind: z.literal('task'), task: z.string() }),
]);

export type PurchaseOrigin = z.output<typeof purchaseOriginSchema>;

interface AllowedByFields {
  readonly allowedBy?: AllowedBy | undefined;
  readonly approval?: string | undefined;
}

// The allowance of a record. A record written before this change holds an `approval` text instead,
// which was `lift` or the ID of the approval.
export function readAllowedBy(fields: AllowedByFields): AllowedBy {
  if (fields.allowedBy !== undefined) {
    return fields.allowedBy;
  }

  return fields.approval === undefined || fields.approval === 'lift'
    ? { kind: 'lift' }
    : { kind: 'approval', approval: fields.approval };
}
