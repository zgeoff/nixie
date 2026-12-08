import type { LiveRecord } from '../conversation/use-live-records';

export interface Caption {
  readonly sequence: number;
  readonly speaker: 'you' | 'nixie';
  readonly text: string;
}

// what the user said is a dictated owner message, and what the speech layer said in its own words
// is a `call.spoke` line
const speakers = new Map<string, Caption['speaker']>([
  ['owner_message', 'you'],
  ['call.spoke', 'nixie'],
]);

// The captions of a call, from the records of its thread. A line whose text was forgotten shows no
// caption.
export function collectCaptions(records: readonly LiveRecord[]): Caption[] {
  return records.flatMap((record): Caption[] => {
    const speaker = speakers.get(record.kind);
    const text = record.message?.text;

    return speaker === undefined || text === undefined
      ? []
      : [{ sequence: record.sequence, speaker, text }];
  });
}
