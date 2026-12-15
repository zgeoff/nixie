import { screenContentSchema } from '@heynixie/contract';
import { defineTool, wholeNumber } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { readDeviceByShortID } from '../device/read-device-by-short-id';
import { deviceDeclaration } from './device-declaration';
import { deviceInput } from './device-input';
import type { DeviceToolOptions } from './device-tool-options';
import { pickShowRefusal } from './pick-show-refusal';
import { refuseDevice } from './refuse-device';
import { resolveScreenImages } from './resolve-screen-images';
import { screenContentInput } from './screen-content-input';
import { writeShow } from './write-show';

const showInput = z.strictObject({
  device: deviceInput,
  content: screenContentInput,
  minutes: wholeNumber()
    .min(1)
    .max(1440)
    .exactOptional()
    .describe(
      'How many minutes the show lasts before the screen goes back, from 1 to 1440, ' +
        'such as 30. Leave it out to keep the show until the next one.',
    ),
});

const showOutput = z.strictObject({
  shown: z.boolean().exactOptional(),
  until: z.string().nullable().exactOptional(),
  waiting: z
    .boolean()
    .exactOptional()
    .describe('true when the device is offline and the show waits'),
  refused: z.string().exactOptional().describe('the code of the refusal'),
  message: z.string().exactOptional(),
});

const offlineMessage =
  'The device is offline. The show waits, and the device shows it when it comes back online.';

const offlineMinutesMessage = `${offlineMessage} Its minutes start when the device comes back online.`;

export function buildDeviceShowTool(options: DeviceToolOptions): ToolDefinition {
  return defineTool({
    name: 'device.show',
    description:
      "Puts markdown or a stored image on the whole of a device's screen, over its layout " +
      'and its idle scene, and returns when the show ends. Use it to show {{ owner.name }} ' +
      'something now, such as a recipe or a photo. To show something whenever the screen ' +
      'is free, use device.set_idle, and to fill one part of the screen, use device.region. ' +
      'It refuses a device whose screen is off, which only the device itself switches on. ' +
      'An offline device shows it when it comes back, and its minutes count from then. ' +
      "This doesn't notify {{ owner.name }}, and they may not be looking at the screen.",
    input: showInput,
    output: showOutput,
    declaration: {
      ...deviceDeclaration,
      effects: ['write'],
      content: ['content'],
      results: {
        shown: 'owner_data',
        until: 'owner_data',
        waiting: 'owner_data',
        refused: 'owner_data',
        message: 'owner_data',
      },
    },
    execution: 'direct',
    run: async (call, context) => {
      const input = call.input;

      const device = await readDeviceByShortID(options.log.writer.db, input.device);

      const resolved = await resolveScreenImages(options.log, [
        screenContentSchema.parse(input.content),
      ]);

      const refusal = pickShowRefusal({ device, images: resolved.states });
      const [content] = resolved.blocks;

      if (refusal !== null || device === null || content === undefined) {
        return { status: 'ok', ...refuseDevice(refusal ?? 'UNKNOWN_DEVICE') };
      }

      const lastsMs = input.minutes === undefined ? null : input.minutes * 60_000;

      // A show that waits for an offline device counts its minutes from the time the device comes
      // online, so a device that comes back late still shows it.
      if (!options.streams.isOnline(device.deviceID)) {
        await writeShow(options, {
          deviceID: device.deviceID,
          thread: context.run.thread,
          content,
          untilMs: null,
          lastsMs,
        });

        return {
          status: 'ok',
          result: {
            shown: true,
            until: null,
            waiting: true,
            message: lastsMs === null ? offlineMessage : offlineMinutesMessage,
          },
        };
      }

      const untilMs = lastsMs === null ? null : options.clock.now() + lastsMs;

      await writeShow(options, {
        deviceID: device.deviceID,
        thread: context.run.thread,
        content,
        untilMs,
      });

      const until = untilMs === null ? null : new Date(untilMs).toISOString();

      return { status: 'ok', result: { shown: true, until } };
    },
  });
}
