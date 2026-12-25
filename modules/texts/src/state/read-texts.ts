import { parseStored } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { TEXT_KINDS } from '../constants.ts';
import type { TextRow, TextsScope } from '../types.ts';

export interface OpenedText {
  readonly textID: string;

  // null when its record is damaged.
  readonly from: string | null;
  readonly body: string | null;
  readonly atMs: number;
}

const arrivedPayload = z.object({ from: z.string(), body: z.string() });

// The words of texts that arrived, in one batch. One that is forgotten is left out, and a damaged one
// hides only its own words.
export async function readTexts(
  tx: Pick<ReadTx<TextsScope>, 'readPayloads'>,
  rows: readonly TextRow[],
): Promise<readonly OpenedText[]> {
  const kept = rows.flatMap((row) =>
    row.event_id === null ? [] : [{ textID: row.text_id, atMs: row.at_ms, eventID: row.event_id }],
  );

  if (kept.length === 0) {
    return [];
  }

  const opened = await tx.readPayloads(kept.map((text) => text.eventID));

  return kept.map((text) => {
    const payload = opened.get(text.eventID);

    const words =
      payload?.kind === 'present'
        ? parseStored(TEXT_KINDS.arrived, arrivedPayload, payload.payload)
        : { from: null, body: null };

    return { textID: text.textID, from: words.from, body: words.body, atMs: text.atMs };
  });
}
