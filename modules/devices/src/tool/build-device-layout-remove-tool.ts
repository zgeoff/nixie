import { defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { readDeviceByShortID } from '../device/read-device-by-short-id';
import { deviceDeclaration } from './device-declaration';
import type { DeviceToolOptions } from './device-tool-options';
import { formatSavedNames } from './format-saved-names';
import { refuseDevice } from './refuse-device';
import { savedLayoutInput } from './saved-layout-input';
import { writeLayoutRemove } from './write-layout-remove';

export function buildDeviceLayoutRemoveTool(options: DeviceToolOptions): ToolDefinition {
  return defineTool({
    name: 'device.layout_remove',
    description:
      'Deletes a saved layout of a device for good. Use it when {{ owner.name }} no longer ' +
      'wants a layout that device.layout_save kept. The layout the device holds now stays ' +
      'as it is. An unknown name is refused, and the refusal lists the saved names.',
    input: z.strictObject({ device: savedLayoutInput.device, name: savedLayoutInput.name }),
    output: z.strictObject({
      device: z.string().exactOptional(),
      name: z.string().exactOptional(),
      ...savedLayoutInput.refusalProperties,
    }),
    declaration: {
      ...deviceDeclaration,
      effects: ['delete'],
      results: {
        device: 'owner_data',
        name: 'owner_data',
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

      const outcome = await writeLayoutRemove(options, {
        deviceID: device.deviceID,
        thread: context.run.thread,
        name: input.name,
      });

      if (!outcome.removed) {
        return {
          status: 'ok',
          ...refuseDevice(
            'UNKNOWN_LAYOUT',
            `This device has no saved layout named ${input.name}. ${formatSavedNames(outcome.names)}`,
          ),
        };
      }

      return { status: 'ok', result: { device: device.deviceID, name: input.name } };
    },
  });
}
