import { pickField } from '../../../system/utils/pick-field.ts';
import type { TranscriptRecord } from '../types.ts';

// The words of the summary that a turn opened with, from its record in the transcript. null for one
// that an earlier release erased, that nixie keeps back, or that hasn't loaded.
export function pickSummaryText(
  records: readonly Pick<TranscriptRecord, 'kind' | 'turnID' | 'text'>[],
  turnID: string,
): string | null {
  const text = records.find(
    (record) => record.kind === 'compacted' && record.turnID === turnID,
  )?.text;

  const words: unknown = typeof text === 'string' ? JSON.parse(text) : null;
  const summary = pickField(words, 'summary');

  return typeof summary === 'string' ? summary : null;
}
