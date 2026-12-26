import type { ActionResult } from '@heynixie/kernel';
import type { OverLimit } from '@heynixie/threads';
import { z } from 'zod';

const note = z.looseObject({ text: z.string() });
const reflection = z.looseObject({ reflectionID: z.string(), text: z.string() });
const entry = z.record(z.string(), z.unknown());

const page = z.looseObject({
  title: z.string(),
  version: z.int(),
  recordCount: z.int(),
  note: note.nullable(),
  reflections: z.array(reflection),
  items: z.array(z.unknown()),
  entries: z.array(entry),
  next: z.string().nullable(),
});

const kept = z.strictObject({ momentID: z.string(), version: z.int(), keptThisWeek: z.int() });
const listed = z.looseObject({ momentID: z.string(), title: z.string().nullable() });

const found = z.strictObject({
  moments: z.array(listed),
  next: z.string().nullable(),
  isMeaningReady: z.boolean(),
  lastForgetSeq: z.int().exactOptional(),
});

// What a read, a keep or a find returned. A result that isn't done fails the test with what it was.
export function parseMomentPage(result: ActionResult | OverLimit): z.infer<typeof page> {
  return page.parse(pickDone(result));
}

export function parseKept(result: ActionResult | OverLimit): z.infer<typeof kept> {
  return kept.parse(pickDone(result));
}

export function parseFound(result: ActionResult | OverLimit): z.infer<typeof found> {
  return found.parse(pickDone(result));
}

function pickDone(result: ActionResult | OverLimit): unknown {
  if (result.kind !== 'done') {
    throw new Error(`the action ended ${JSON.stringify(result)}`);
  }

  return result.value;
}
