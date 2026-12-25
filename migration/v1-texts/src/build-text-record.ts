import type { ImportRecord } from '@heynixie/events/import';
import { TEXT_KINDS, TEXT_SUBJECT_TYPE } from '@heynixie/texts';
import type { TextArrivedClear, TextArrivedPayload } from '@heynixie/texts';
import type { StagedStore } from '@heynixie/v1-import/extension';
import type { V1Text } from './types.ts';

// The texts.arrived that a poll of a live nixie would have written for the text.
export function buildTextRecord(
  text: V1Text,
  eventID: string,
  actors: Pick<StagedStore['actors'], 'systemID'>,
): ImportRecord {
  const clear: TextArrivedClear = {
    providerID: text.providerID,
    receivedAtMs: text.receivedAtMs,
    numberID: null,
  };

  const payload: TextArrivedPayload = { from: text.from, body: text.body };

  return {
    eventID,
    atMs: text.keptAtMs,
    actorID: actors.systemID,
    kind: TEXT_KINDS.arrived,
    subject: { type: TEXT_SUBJECT_TYPE, id: text.textID },
    shortID: text.shortID,
    references: [],
    clear: { ...clear },
    content: { kind: 'present', payload: { ...payload } },
  };
}
