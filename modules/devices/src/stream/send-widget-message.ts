import type { PageData } from '@heynixie/contract';
import { readDevices } from '../device/read-devices';
import { readLayout } from '../layout/read-layout';
import type { DeviceToolOptions } from '../tool/device-tool-options';

export async function sendWidgetMessage(
  options: DeviceToolOptions,
  instance: string,
  data: PageData,
): Promise<number> {
  const devices = await readDevices(options.log.writer.db);

  let sent = 0;

  for (const device of devices) {
    if (!device.capabilities.screen || options.streams.readPixels(device.deviceID) === null) {
      continue;
    }

    const layout = await readLayout(options.log, device.deviceID, options.clock.now());

    for (const region of layout?.regions ?? []) {
      const shown = region.shown;

      if (
        shown?.content.kind === 'html' &&
        shown.content.widget?.instance === instance &&
        options.streams.sendMessage(device.deviceID, {
          region: region.name,
          shown: shown.shownID,
          data,
          retain: false,
        })
      ) {
        sent += 1;
      }
    }
  }

  return sent;
}
