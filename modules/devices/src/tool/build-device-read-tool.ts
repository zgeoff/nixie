import { regionContentSchema } from '@heynixie/contract';
import { defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { readDeviceByShortID } from '../device/read-device-by-short-id';
import { readLayout } from '../layout/read-layout';
import { writeDeviceCopy } from '../record/write-device-copy';
import type { DeviceToolOptions } from './device-tool-options';
import { noteDeclaration } from './note-declaration';
import { refuseDevice } from './refuse-device';
import { regionInput } from './region-input';
import { toStoredContent } from './to-stored-content';

export function buildDeviceReadTool(options: DeviceToolOptions): ToolDefinition {
  return defineTool({
    name: 'device.read',
    description:
      'Reads the widget instance in one region, even offline. Use widget.read for its files and inputs. A blank region returns null.',
    input: regionInput.pick({ device: true, region: true }),
    output: z.strictObject({
      device: z.string().exactOptional(),
      region: z.string().exactOptional(),
      instance: z.string().nullable().exactOptional(),
      content: regionContentSchema.nullable().exactOptional(),
      refused: z.string().exactOptional(),
      message: z.string().exactOptional(),
    }),
    declaration: {
      ...noteDeclaration,
      results: {
        device: 'owner_data',
        region: 'owner_data',
        instance: 'owner_data',
        content: 'untrusted',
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

      if (!device.capabilities.screen) {
        return { status: 'ok', ...refuseDevice('SCREEN_OFF') };
      }

      const layout = await readLayout(options.log, device.deviceID, options.clock.now());

      const region = layout?.regions.find((candidate) => candidate.name === input.region);

      if (region === undefined) {
        return { status: 'ok', ...refuseDevice('UNKNOWN_REGION') };
      }

      const shown = region.shown;
      const widget = shown?.content.kind === 'html' ? shown.content.widget : undefined;

      const value =
        widget !== undefined || shown === null
          ? { instance: widget?.instance ?? null }
          : { content: toStoredContent(shown.content) };

      const sources = shown === null ? [] : [shown.sequence, shown.callSequence ?? shown.sequence];

      return {
        status: 'ok',
        result: { device: device.deviceID, region: region.name, ...value },
        writeBeside: (tx, result) => writeDeviceCopy(tx, options.log, result, { sources }),
      };
    },
  });
}
