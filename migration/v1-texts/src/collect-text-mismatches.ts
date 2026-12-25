import type { JsonObject } from '@heynixie/events';
import type { ImportRecord } from '@heynixie/events/import';
import type { Mismatch } from '@heynixie/v1-import/extension';

export interface StagedText {
  readonly textID: string;
  readonly shortID: string | null;
  readonly atMs: number;
  readonly clear: JsonObject;

  // null when it can't be read back
  readonly payload: JsonObject | null;
}

// Compares the texts that the import wanted to write with the staged ones. No mismatch says a text's
// words, only its short ID.
export function collectTextMismatches(
  wanted: readonly ImportRecord[],
  staged: readonly StagedText[],
): readonly Mismatch[] {
  const byID = Map.groupBy(staged, (text) => text.textID);

  const differing = wanted.flatMap((record): Mismatch[] => {
    const what = `text ${record.shortID ?? record.subject.id}`;
    const [found, ...others] = byID.get(record.subject.id) ?? [];

    const expected: StagedText = {
      textID: record.subject.id,
      shortID: record.shortID ?? null,
      atMs: record.atMs,
      clear: record.clear ?? {},
      payload: record.content.kind === 'present' ? record.content.payload : null,
    };

    return others.length === 0 && Bun.deepEquals(found, expected)
      ? []
      : [{ what, detail: 'its staged event is not the one that v1 gives' }];
  });

  return staged.length <= wanted.length
    ? differing
    : [
        ...differing,
        {
          what: 'texts',
          detail: `the staged log holds ${String(staged.length)} texts, expected ${String(wanted.length)}`,
        },
      ];
}
