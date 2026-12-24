import type { PictureLimit } from '../../types.ts';
import type { LoopRecord } from '../state/types.ts';
import { buildRecordTally } from './build-record-tally.ts';
import { collectSentOrder } from './collect-sent-order.ts';
import { pickPictureCut } from './pick-picture-cut.ts';
import type { PictureRecord } from './pick-picture-cut.ts';

// What the model reads once the oldest pictures were left out.
export interface PictureNotice {
  // The newest record with a picture then. The notice takes its ID and time from it, so it reads the same
  // on every request.
  readonly anchor: LoopRecord;
  readonly leftOut: number;

  // What brought more pictures than one request carries, or null when many records did together.
  readonly oversized: 'message' | 'result' | null;
}

export interface PicturePlan {
  // The records whose pictures the next request carries.
  readonly carried: ReadonlySet<string>;

  // Each notice under the ID of the request that began with it, and under null for the next one.
  readonly notices: ReadonlyMap<string | null, PictureNotice>;
}

const NO_PICTURES: PicturePlan = { carried: new Set(), notices: new Map() };

// Goes through the requests that the transcript sent, and leaves pictures out at each as that request did.
// So the next one leaves out the same ones, and the records and the limit decide alone. null is the limit
// of a model that sees no pictures.
export function pickPicturePlan(
  records: readonly LoopRecord[],
  limit: PictureLimit | null,
): PicturePlan {
  if (limit === null) {
    return NO_PICTURES;
  }

  const notices = new Map<string | null, PictureNotice>();
  const byID = new Map(records.map((record) => [record.eventID, record]));

  let kept: readonly PictureRecord[] = [];

  const cutBefore = (requestID: string | null) => {
    const cut = pickPictureCut(kept, limit);
    const anchor = byID.get(kept.at(-1)?.eventID ?? '');

    if (cut !== null && anchor !== undefined) {
      const oversized = cut.oversizedID === null ? undefined : byID.get(cut.oversizedID);

      notices.set(requestID, {
        anchor,
        leftOut: cut.leftOut,
        oversized: oversized === undefined ? null : pickOversizedKind(oversized),
      });

      kept = cut.kept;
    }
  };

  for (const record of collectSentOrder(records)) {
    if (record.kind === 'request-started') {
      cutBefore(record.requestID);
    }

    const tally = buildRecordTally(record);

    if (tally.count > 0) {
      kept = [...kept, { eventID: record.eventID, tally }];
    }
  }

  cutBefore(null);

  return { carried: new Set(kept.map((record) => record.eventID)), notices };
}

function pickOversizedKind(record: LoopRecord): 'message' | 'result' {
  return record.kind === 'input' ? 'message' : 'result';
}
