import type { Definitions, Log } from '@heynixie/log/records';
import { writeRecords } from '@heynixie/log/records';
import { placesActedCodec } from '../place/places-acted-codec';

export interface PlaceActedSeedContext {
  readonly log: Log;
  readonly definitions: () => Definitions;
}

export interface PlaceActedSeed {
  readonly placeID: string;
  readonly shortID: string;
  readonly callID: string;
  readonly tool: string;
  readonly thread: string;

  // true for a site or a mail domain, whose IDs sit in the payload; any other place keeps them in
  // the record's erasable fields
  readonly isOpen: boolean;
}

// A record of a call that an act place allowed, which an earlier release wrote and nothing writes
// now, so a test seeds one to see an old log read and forget.
export async function seedPlaceActed(
  context: PlaceActedSeedContext,
  acted: PlaceActedSeed,
): Promise<void> {
  const link = { placeID: acted.placeID, shortID: acted.shortID };
  const call = { callID: acted.callID, tool: acted.tool };
  const payload = acted.isOpen ? { ...link, ...call } : call;

  await writeRecords(context.log, [
    {
      kind: placesActedCodec.kind,
      definitions: context.definitions(),
      thread: acted.thread,
      payload: placesActedCodec.encode(payload),
      ...(acted.isOpen ? {} : { erasable: link }),
    },
  ]);
}
