import { isJSONWithin, pageMessageLimitBytes } from '@heynixie/contract';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { readDeviceByShortID } from '../device/read-device-by-short-id';
import { readLayout } from '../layout/read-layout';
import { deviceInput } from './device-input';
import type { DeviceToolOptions } from './device-tool-options';
import { noteDeclaration } from './note-declaration';
import { refuseDevice } from './refuse-device';

const sendArguments = z.object({
  device: z.string(),
  region: z.string(),
  data: z.json().refine((data) => isJSONWithin(data, pageMessageLimitBytes), 'at most 16 KiB'),
  retain: z.boolean().optional(),
});

export function buildDeviceSendToPageTool(options: DeviceToolOptions): ToolDefinition {
  return {
    name: 'device.send_to_page',
    description:
      'Sends a message into a page that a region of a device shows, and the page reads it ' +
      'with nixie.onMessage, so it changes with no reload. Use it to update a page you put ' +
      'there with device.region, such as a new score. A retained message becomes the ' +
      "page's state, which the page gets again each time it loads, until new content " +
      'replaces the page. It refuses a region that shows no page, or a device whose screen ' +
      'is off. An offline device returns OFFLINE, though a retained message is still kept.',
    input: {
      type: 'object',
      properties: {
        device: deviceInput,
        region: {
          type: 'string',
          minLength: 1,
          description: 'The name of a region that shows a page, such as scoreboard.',
        },
        data: {
          description:
            'The message, any JSON value up to 16 KiB, such as { "home": 3, "away": 1 }.',
        },
        retain: {
          type: 'boolean',
          description:
            "true to keep this message as the page's state across reloads and reconnects. " +
            'Leave it out to send it once.',
        },
      },
      required: ['device', 'region', 'data'],
      additionalProperties: false,
    },
    output: {
      type: 'object',
      properties: {
        device: { type: 'string' },
        region: { type: 'string' },
        delivered: { type: 'boolean' },
        refused: { type: 'string', description: 'the code of the refusal' },
        message: { type: 'string' },
      },
      additionalProperties: false,
    },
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
    run: async (call) => {
      const parsed = sendArguments.safeParse(call.input);

      if (!parsed.success) {
        return { status: 'error', message: z.prettifyError(parsed.error) };
      }

      const args = parsed.data;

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
      const message = { region: region.name, shown: region.shown.shownID, data: args.data, retain };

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
  };
}
