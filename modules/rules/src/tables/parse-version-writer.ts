import { z } from 'zod';
import type { RulesTables } from '../schema/rules-tables.ts';
import type { NoteWriter } from '../types.ts';

const clearSchema = z.object({ noteBy: z.enum(['you', 'nixie']).optional() });

// Who wrote the note that a version of a rule brought in: whom the version names, or else whoever
// made it. you is your actor's ID.
export function parseVersionWriter(
  row: Pick<RulesTables['rules_rule_versions'], 'actor_id' | 'clear_json'>,
  you: string,
): NoteWriter {
  const clear = clearSchema.parse(JSON.parse(row.clear_json));

  return clear.noteBy ?? (row.actor_id === you ? 'you' : 'nixie');
}
