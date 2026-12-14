import { readImageState } from '@heynixie/connectors/image';
import { regionContentSchema } from '@heynixie/contract';
import type { RegionContent } from '@heynixie/contract';
import type { Log } from '@heynixie/log/records';
import { deviceRegionShownCodec } from '../record/device-region-shown-codec';
import { readScreenRecord } from '../screen/read-screen-record';
import type { ShownRegion } from '../types';
import { readWidgetPlacement } from '../widget/read-widget-placement';
import { isRegionActive } from './is-region-active';

// What a region shows now, from the record its row points at. A record whose minutes passed gives
// way to the one it covered when it asked for that, and else to a blank region. A record that a
// forget or a reset removed, or whose image is gone, shows nothing, at any time.
export async function readRegionState(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  sequence: number,
  nowMs: number,
): Promise<ShownRegion | null> {
  const next: { sequence: number | null } = { sequence };

  while (next.sequence !== null) {
    const record = await readScreenRecord(log, next.sequence);

    if (record === null || record.fields === null) {
      return null;
    }

    const payload = deviceRegionShownCodec.decode(record.payload);

    if (isRegionActive(payload.until, nowMs)) {
      if (payload.instance !== undefined) {
        const placement = await readWidgetPlacement(log, payload.instance);

        if (placement === null) {
          return null;
        }

        return {
          shownID: `${payload.shownID}.${placement.revision}`,
          sequence: next.sequence,
          content: placement.content,
          untilMs: payload.until,
          callSequence: placement.callSequence,
        };
      }

      return readShown(log, next.sequence, payload, record.fields['content']);
    }

    // a record covers only an earlier one, so the walk ends
    next.sequence =
      payload.onEnd === 'previous' && payload.previous !== null && payload.previous < next.sequence
        ? payload.previous
        : null;
  }

  return null;
}

interface ShownPayload {
  readonly shownID: string;
  readonly until: number | null;
  readonly call: number | null;
}

async function readShown(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  sequence: number,
  payload: ShownPayload,
  stored: unknown,
): Promise<ShownRegion | null> {
  const parsed = regionContentSchema.safeParse(stored);

  if (!parsed.success || !(await probeContentReadable(log, parsed.data))) {
    return null;
  }

  return {
    shownID: payload.shownID,
    sequence,
    content: parsed.data,
    untilMs: payload.until,
    callSequence: payload.call,
  };
}

async function probeContentReadable(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  content: RegionContent,
): Promise<boolean> {
  if (content.kind !== 'image') {
    return true;
  }

  const image = await readImageState(log, content.image);

  return image.state === 'ok';
}
