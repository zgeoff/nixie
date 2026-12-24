import { z } from 'zod';
import type { StepResult } from './start-moment-host.ts';

const note = z.looseObject({ text: z.string() });
const reflection = z.looseObject({ reflectionID: z.string(), text: z.string() });
const entry = z.record(z.string(), z.unknown());

const page = z.looseObject({
  title: z.string(),
  version: z.int(),
  recordCount: z.int(),
  note: note.nullable(),
  reflections: z.array(reflection),
  itemIDs: z.array(z.unknown()),
  entries: z.array(entry),
  next: z.string().nullable(),
});

const kept = z.strictObject({ momentID: z.string(), version: z.int(), keptThisWeek: z.int() });

// What a read or a keep returned. A result that isn't done fails the test with what it was.
export function parseMomentPage(result: StepResult): z.infer<typeof page> {
  return page.parse(pickDone(result));
}

export function parseKept(result: StepResult): z.infer<typeof kept> {
  return kept.parse(pickDone(result));
}

function pickDone(result: StepResult): unknown {
  if (result.kind !== 'done') {
    throw new Error(`the action ended ${JSON.stringify(result)}`);
  }

  return result.value;
}
