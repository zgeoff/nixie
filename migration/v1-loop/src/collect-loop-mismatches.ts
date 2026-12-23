import { findLoopEventIssue } from '@heynixie/agent/import';
import type { JsonObject, Reference } from '@heynixie/events';
import type { ImportRecord } from '@heynixie/events/import';
import type { Mismatch } from '@heynixie/v1-import/extension';

// One loop event as the staged store reads it back.
export interface FoundLoopEvent {
  readonly atMs: number;
  readonly actorID: string;
  readonly kind: string;
  readonly clear: JsonObject;
  readonly references: readonly Reference[];

  // null when the payload is erased or would not open.
  readonly payload: JsonObject | null;
}

// Compares each loop event the import should hold with the one in its place, field by field.
export function collectLoopMismatches(
  expected: readonly ImportRecord[],
  found: readonly FoundLoopEvent[],
): Mismatch[] {
  const mismatches: Mismatch[] = [];
  const count = Math.max(expected.length, found.length);

  for (let index = 0; index < count; index += 1) {
    const what = `loop event ${String(index + 1)} of ${String(expected.length)}`;
    const want = expected[index];
    const got = found[index];

    if (want === undefined || got === undefined) {
      mismatches.push({
        what,
        detail: `expected ${want?.kind ?? 'no event'}, found ${got?.kind ?? 'none'}`,
      });

      continue;
    }

    const fields: readonly (readonly [string, unknown, unknown])[] = [
      ['kind', want.kind, got.kind],
      ['atMs', want.atMs, got.atMs],
      ['actorID', want.actorID, got.actorID],
      ['clear', want.clear ?? {}, got.clear],
      ['references', want.references ?? [], got.references],
      ['payload', want.content.kind === 'present' ? want.content.payload : null, got.payload],
    ];

    for (const [field, wanted, actual] of fields) {
      if (!Bun.deepEquals(wanted, actual, true)) {
        mismatches.push({
          what,
          detail: `${want.kind} has another ${field} than v1's records give`,
        });
      }
    }

    // Another kind is reported above, and may be one that the agent never reads.
    const issue = got.kind === want.kind ? findLoopEventIssue(got) : null;

    if (issue !== null) {
      mismatches.push({ what, detail: `the agent can't read it: ${issue}` });
    }
  }

  return mismatches;
}
