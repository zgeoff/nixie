import { z } from 'zod';
import { toShownMemory } from './to-shown-memory.ts';

const heldWords = z.object({ itemID: z.string(), wordsVersion: z.int() });
const recalled = z.object({ kind: z.literal('recalled'), items: z.array(heldWords) });
const written = heldWords.extend({ kind: z.literal('written') });

// The facts that a result of one of memory's tools shows or wrote, so a turn can list them. A topic's
// page shows no words of a fact.
export function listShownItems(operation: string, value: unknown): readonly string[] {
  if (operation === 'memory.recall') {
    const parsed = recalled.safeParse(value);

    return (parsed.data?.items ?? []).map((item) => toShownMemory(item.itemID, item.wordsVersion));
  }

  if (operation === 'memory.remember' || operation === 'memory.edit') {
    const parsed = written.safeParse(value);

    return parsed.success ? [toShownMemory(parsed.data.itemID, parsed.data.wordsVersion)] : [];
  }

  return [];
}
