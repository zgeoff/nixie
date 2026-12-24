import { isDeepStrictEqual } from 'node:util';
import { isRecord } from '@zgeoff/std';
import { z } from 'zod';
import type { Binding, Sites } from '../types.ts';
import { bindingSchema } from './binding-schema.ts';

const approvedSchema = z.strictObject({
  approvedByAction: z.literal(true),
  placement: z.strictObject({
    kind: z.literal('typed'),
    cardPart: z.enum(['number', 'expiry', 'security-code']),
  }),
});

const listSchema = z
  .array(bindingSchema)
  .min(1, 'name a site the secret may go to')
  .refine(
    (bindings) => hasOneUse(bindings),
    'a secret that is typed is never sent, a client secret goes to token sites alone, and a card has one part',
  );

// One binding, a list of them, or a card that goes where the approved action says. The shape picks the
// schema, so an error names the field that is wrong, which a union's error doesn't.
export const sitesSchema = z.unknown().transform((sites, context): Sites => {
  const parsed = pickSchema(sites).safeParse(sites);

  if (parsed.success) {
    return parsed.data;
  }

  for (const issue of parsed.error.issues) {
    context.addIssue({ ...issue });
  }

  return z.NEVER;
});

function pickSchema(sites: unknown): z.ZodType<Sites> {
  if (Array.isArray(sites)) {
    return listSchema;
  }

  return isRecord(sites) && 'approvedByAction' in sites ? approvedSchema : bindingSchema;
}

function hasOneUse(bindings: readonly Binding[]): boolean {
  const uses = bindings.map((binding) => pickUse(binding));

  return uses.every((use) => isDeepStrictEqual(use, uses[0]));
}

// How the secret leaves nixie, as every binding of one secret has to agree on.
function pickUse(binding: Binding) {
  const placement = binding.placement;

  if (placement.kind === 'typed') {
    return { kind: 'typed', cardPart: placement.cardPart };
  }

  return { kind: placement.kind === 'client' ? 'client' : 'sent' };
}
