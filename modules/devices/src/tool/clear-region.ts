import { withWriteTransaction } from '@heynixie/log/records';
import { readDeviceByShortID } from '../device/read-device-by-short-id';
import { readLayout } from '../layout/read-layout';
import type { DeviceTables } from '../types';
import type { DeviceToolOptions } from './device-tool-options';

export async function clearRegion(
  options: DeviceToolOptions,
  id: string,
  region: string,
  sequence: number,
) {
  const device = await readDeviceByShortID(options.log.writer.db, id);

  if (!device) {
    return 'UNKNOWN_DEVICE';
  }

  if (!device.capabilities.screen) {
    return 'SCREEN_OFF';
  }

  const deviceID = device.deviceID;

  if (!options.streams.isOnline(deviceID)) {
    return 'OFFLINE';
  }

  const cleared = await withWriteTransaction(options.log.writer, async (tx) => {
    const db = tx.$extendTables<DeviceTables>();
    const log = { ...options.log, writer: { ...options.log.writer, db: tx } };

    const layout = await readLayout(log, deviceID, options.clock.now());

    const row = await db
      .selectFrom('device_layouts')
      .select('layout_sequence')
      .where('device_id', '=', deviceID)
      .executeTakeFirst();

    if (
      !row ||
      row.layout_sequence > sequence ||
      !layout?.regions.some((item) => item.name === region)
    ) {
      return false;
    }

    await db
      .deleteFrom('device_regions')
      .where('device_id', '=', deviceID)
      .where('region', '=', region)
      .execute();

    await db
      .updateTable('devices')
      .set({ updated_at: options.clock.now() })
      .where('device_id', '=', deviceID)
      .execute();

    return true;
  });

  if (!cleared) {
    return 'UNKNOWN_REGION';
  }

  options.streams.errors.remove(deviceID, region);
  options.streams.tickets.remove(deviceID, region);
  options.streams.messages.remove(deviceID, region);
  options.streams.fetches.remove(deviceID, region);

  return null;
}
