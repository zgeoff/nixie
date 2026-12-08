import type { LiveRecord } from '../conversation/use-live-records';

export interface Caption {
  readonly sequence: number;
  readonly speaker: 'you' | 'nixie';
  readonly text: string;
}

// The captions of a call, from the records of its thread: an owner message whose every span was
// dictated, so a typed message is none, and a `call.spoke` line of the speech layer's own words. A
// line whose text was forgotten shows no caption.
export function collectCaptions(records: readonly LiveRecord[]): Caption[] {
  return records.flatMap((record): Caption[] => {
    const speaker = pickSpeaker(record);
    const text = record.message?.text;

    return speaker === null || text === undefined
      ? []
      : [{ sequence: record.sequence, speaker, text }];
  });
}

function pickSpeaker(record: LiveRecord): Caption['speaker'] | null {
  if (record.kind === 'call.spoke') {
    return 'nixie';
  }

  const spans = record.message?.spans ?? [];

  return record.kind === 'owner_message' &&
    spans.length > 0 &&
    spans.every((span) => span.source === 'dictated')
    ? 'you'
    : null;
}
