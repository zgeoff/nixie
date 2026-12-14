import type { Log } from '@heynixie/log/records';
import type { ProjectStore } from '@heynixie/projects';
import { deviceRegionShownCodec } from '../record/device-region-shown-codec';
import { readScreenRecord } from '../screen/read-screen-record';
import type { ShownRegion } from '../types';
import { readWidgetPlacement } from '../widget/read-widget-placement';
import { isRegionActive } from './is-region-active';

export async function readRegionState(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  sequence: number,
  nowMs: number,
  previewProjects?: ProjectStore,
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
        const placement = await readWidgetPlacement(log, payload.instance, previewProjects);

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

      return null;
    }

    // a record covers only an earlier one, so the walk ends
    next.sequence =
      payload.onEnd === 'previous' && payload.previous !== null && payload.previous < next.sequence
        ? payload.previous
        : null;
  }

  return null;
}
