import { defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { readDeviceByShortID } from '../device/read-device-by-short-id';
import { readSavedLayouts } from '../layout/read-saved-layouts';
import { deviceDeclaration } from './device-declaration';
import type { DeviceToolOptions } from './device-tool-options';
import { refuseDevice } from './refuse-device';
import { savedLayoutInput } from './saved-layout-input';

const outputSchema = z.strictObject({
  device: z.string().exactOptional(),
  layouts: z.array(z.looseObject({})).exactOptional(),
  ...savedLayoutInput.refusalProperties,
});

export function buildDeviceLayoutsTool(options: DeviceToolOptions): ToolDefinition {
  return defineTool({
    name: 'device.list_layouts',
    description:
      'Lists the layouts saved for one device, by name, each with the time it was saved. ' +
      'Use it to find the name to pass to device.layout_restore or device.layout_remove. ' +
      'It leaves out the layout the device holds now, which device.list shows.',
    input: z.strictObject({ device: savedLayoutInput.device }),
    output: outputSchema,
    declaration: {
      ...deviceDeclaration,
      effects: ['read'],
      results: {
        device: 'owner_data',
        layouts: 'owner_data',
        refused: 'owner_data',
        message: 'owner_data',
      },
    },
    execution: 'direct',
    run: async (call) => {
      const input = call.input;

      const device = await readDeviceByShortID(options.log.writer.db, input.device);

      if (device === null) {
        return { status: 'ok', ...refuseDevice('UNKNOWN_DEVICE') };
      }

      const saved = await readSavedLayouts(options.log.writer.db, device.deviceID);

      return {
        status: 'ok',
        result: {
          device: device.deviceID,
          layouts: saved.map((layout) => ({
            name: layout.name,
            savedAt: new Date(layout.savedAtMs).toISOString(),
          })),
        },
      };
    },
  });
}
