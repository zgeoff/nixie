import { defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { readDeviceByShortID } from '../device/read-device-by-short-id';
import { deviceDeclaration } from './device-declaration';
import type { DeviceToolOptions } from './device-tool-options';
import { refuseDevice } from './refuse-device';
import { savedLayoutInput } from './saved-layout-input';
import { writeLayoutSave } from './write-layout-save';

export function buildDeviceLayoutSaveTool(options: DeviceToolOptions): ToolDefinition {
  return defineTool({
    name: 'device.layout_save',
    description:
      "Saves a device's layout under a name, with its grid and what each region shows now, " +
      'so device.layout_restore can put it back later. Use it before you change a layout ' +
      '{{ owner.name }} likes, or to keep a set of screens to switch between, such as ' +
      'morning and evening. A save under a name the device already uses replaces that ' +
      'layout. It refuses a device that holds no layout.',
    input: z.strictObject({ device: savedLayoutInput.device, name: savedLayoutInput.name }),
    output: z.strictObject({
      device: z.string().exactOptional(),
      name: z.string().exactOptional(),
      replaced: z.boolean().exactOptional().describe('true when it replaced a saved layout'),
      ...savedLayoutInput.refusalProperties,
    }),
    declaration: {
      ...deviceDeclaration,
      effects: ['write'],
      results: {
        device: 'owner_data',
        name: 'owner_data',
        replaced: 'owner_data',
        refused: 'owner_data',
        message: 'owner_data',
      },
    },
    execution: 'direct',
    run: async (call, context) => {
      const input = call.input;

      const device = await readDeviceByShortID(options.log.writer.db, input.device);

      if (device === null) {
        return { status: 'ok', ...refuseDevice('UNKNOWN_DEVICE') };
      }

      const outcome = await writeLayoutSave(options, {
        deviceID: device.deviceID,
        thread: context.run.thread,
        name: input.name,
      });

      if (outcome === null) {
        return { status: 'ok', ...refuseDevice('NO_LAYOUT') };
      }

      return {
        status: 'ok',
        result: { device: device.deviceID, name: input.name, replaced: outcome === 'replaced' },
      };
    },
  });
}
