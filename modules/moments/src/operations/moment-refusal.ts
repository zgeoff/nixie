import { z } from 'zod';

const plainRefusal = z.strictObject({
  kind: z.enum([
    'not-found',
    'damaged',
    'unchanged',
    'not-on-your-thread',
    'wrong-order',
    'no-such-reflection',
    'no-model',
    'no-such-item',
    'already-linked',
    'not-linked',
    'already-retired',
    'not-retired',
    'not-own',
    'stale-items',
  ]),
});

const staleRefusal = z.strictObject({
  kind: z.literal('stale'),

  // The version the moment is at now.
  version: z.int(),
});

export const momentRefusal = z.discriminatedUnion('kind', [plainRefusal, staleRefusal]);

export type MomentRefusal = z.infer<typeof momentRefusal>;

const SENTENCES: Readonly<Record<MomentRefusal['kind'], string>> = {
  'stale-items': 'Some moments changed since they were read, so nothing was marked.',
  'not-found': 'There is no moment with that ID.',
  damaged: 'nixie cannot read the moment. It can still be forgotten.',
  stale: 'The moment changed since it was read, so nothing was done.',
  unchanged: 'The moment says that already.',
  'not-on-your-thread': 'Both ends must be messages or tool uses of the thread that asks.',
  'wrong-order': 'The last one comes before the first.',
  'no-such-reflection': 'The moment has no reflection with that ID.',
  'no-model': 'Only a model writes a reflection.',
  'no-such-item': 'There is no such item to link to.',
  'already-linked': 'The item is linked to the moment already.',
  'not-linked': 'The item is not linked to the moment.',
  'already-retired': 'The moment is retired already.',
  'not-retired': 'The moment is not retired.',
  'not-own':
    'Only the agent that kept a moment, or the user, can forget it or make it agent level again.',
};

export function describeMomentRefusal(refusal: MomentRefusal): string {
  return SENTENCES[refusal.kind];
}
