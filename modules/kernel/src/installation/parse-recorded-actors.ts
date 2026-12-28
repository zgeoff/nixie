import { z } from 'zod';
import type { RecordedActor } from './types.ts';

const RecordedActorsSchema = z.array(z.object({ role: z.string(), id: z.string() }));

export function parseRecordedActors(text: string): readonly RecordedActor[] | null {
  let value: unknown;

  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }

  const parsed = RecordedActorsSchema.safeParse(value);

  return parsed.success ? parsed.data : null;
}
