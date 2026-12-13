import { wholeNumber } from '@heynixie/tools/definition';
import { z } from 'zod';
import { noteIDInput } from './one-line-pattern';

export const linkSourceInput = z
  .union([
    z.strictObject({ note: noteIDInput }),
    z.strictObject({
      checklist: noteIDInput,
      item: wholeNumber()
        .min(1)
        .describe('The permanent item number on this checklist, such as 3.'),
    }),
    noteIDInput,
  ])
  .describe(
    'Where the link starts, such as {"note":"k3v9q2m7xa"} or {"checklist":"m4d3m2p7js","item":3}. A note ID alone names the whole note.',
  );

export function pickLinkSource(source: z.infer<typeof linkSourceInput>) {
  if (typeof source === 'string') {
    return { from: source };
  }

  return 'note' in source ? { from: source.note } : { from: source.checklist, item: source.item };
}
