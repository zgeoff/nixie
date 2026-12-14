import { isJSONWithin, pageMessageLimitBytes } from '@heynixie/contract';
import { defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { readDeviceByShortID } from '../device/read-device-by-short-id';
import { readLayout } from '../layout/read-layout';
import { deviceInput } from '../tool/device-input';
import type { DeviceToolOptions } from '../tool/device-tool-options';
import { noteDeclaration } from '../tool/note-declaration';
import { refuseDevice } from '../tool/refuse-device';

export function buildDeviceSendToPageTool(options: DeviceToolOptions): ToolDefinition {
  return defineTool({
    name: 'device.send_to_page',
    description: 'Seeds an inline page for renderer tests.',
    input: z.strictObject({
      device: deviceInput,
      region: z
        .string()
        .min(1)
        .describe('The name of a region that shows a page, such as scoreboard.'),
      data: z
        .unknown()
        .refine((data) => isJSONWithin(data, pageMessageLimitBytes), 'at most 16 KiB')
        .describe('The message, any JSON value up to 16 KiB, such as { "home": 3, "away": 1 }.'),
      retain: z
        .boolean()
        .exactOptional()
        .describe(
          "true to keep this message as the page's state across reloads and reconnects. " +
            'Leave it out to send it once.',
        ),
    }),
    output: z.strictObject({
      device: z.string().exactOptional(),
      region: z.string().exactOptional(),
      delivered: z.boolean().exactOptional(),
      refused: z.string().exactOptional().describe('the code of the refusal'),
      message: z.string().exactOptional(),
    }),
    declaration: {
      ...noteDeclaration,
      content: ['data'],
      results: {
        device: 'owner_data',
        region: 'owner_data',
        delivered: 'owner_data',
        refused: 'owner_data',
        message: 'owner_data',
      },
    },
    execution: 'direct',
    run: async (call, context) => {
      const input = call.input;
      const args = input;

      const device = await readDeviceByShortID(options.log.writer.db, args.device);

      if (device === null) {
        return { status: 'ok', ...refuseDevice('UNKNOWN_DEVICE') };
      }

      if (!device.capabilities.screen) {
        return { status: 'ok', ...refuseDevice('SCREEN_OFF') };
      }

      const layout = await readLayout(options.log, device.deviceID, options.clock.now());

      const region = layout?.regions.find((candidate) => candidate.name === args.region);

      if (region === undefined) {
        return { status: 'ok', ...refuseDevice('UNKNOWN_REGION') };
      }

      if (region.shown?.content.kind !== 'html') {
        return { status: 'ok', ...refuseDevice('NOT_A_PAGE') };
      }

      const retain = args.retain === true;

      const message = {
        region: region.name,
        shown: region.shown.shownID,
        data: z.json().parse(args.data),
        retain,
        ...(retain ? { callSequence: context.callSequence } : {}),
      };

      if (retain) {
        options.streams.messages.retain(device.deviceID, message);
      }

      if (!options.streams.sendMessage(device.deviceID, message)) {
        return { status: 'ok', ...refuseDevice('OFFLINE') };
      }

      return {
        status: 'ok',
        result: { device: device.deviceID, region: region.name, delivered: true },
      };
    },
  });
}
