import { readClientLock } from '@heynixie/api';
import { readDeviceByShortID } from '../device/read-device-by-short-id';
import { readLayout } from '../layout/read-layout';
import type { ShownRegion } from '../types';
import type { PageRequestSource } from './types';

interface OpenedPage {
  readonly deviceID: string;
  readonly region: string;
  readonly shown: string;
}

// What a region shows now, when it shows the content that the ticket was issued for.
export async function readPageContent(
  source: PageRequestSource,
  opened: OpenedPage,
): Promise<ShownRegion | null> {
  const db = source.log.writer.db;

  const device = await readDeviceByShortID(db, opened.deviceID);

  if (!device) {
    return null;
  }

  if (device.deviceKind === 'client') {
    const state = await readClientLock(db, device.identityID, { now: () => source.nowMs });

    if (state.locked) {
      return null;
    }
  }

  const layout = await readLayout(source.log, opened.deviceID, source.nowMs);

  const region = layout?.regions.find((candidate) => candidate.name === opened.region);

  return region?.shown?.shownID === opened.shown ? region.shown : null;
}
