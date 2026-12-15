import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { readDeviceByShortID } from '../device/read-device-by-short-id';
import { deviceWatchSetCodec } from '../record/device-watch-set-codec';
import { deviceDeclaration } from './device-declaration';
import { deviceInput } from './device-input';
import type { DeviceToolOptions } from './device-tool-options';
import { refuseDevice } from './refuse-device';

const watchInput = z.strictObject({
  device: deviceInput,
  wake: z
    .array(z.enum(['online', 'offline']))
    .describe(
      'The changes that wake you: online when the device connects, offline when it has ' +
        'been gone 60 seconds, such as ["online"]. Pass [] to be woken by neither.',
    ),
});

const watchOutput = z.strictObject({
  wake: z.array(z.string()).exactOptional(),
  refused: z.string().exactOptional().describe('the code of the refusal'),
  message: z.string().exactOptional(),
});

export function buildDeviceWatchTool(options: DeviceToolOptions): ToolDefinition {
  return defineTool({
    name: 'device.watch',
    description:
      'Sets whether a device coming online or going offline wakes you, and returns the list ' +
      'it set. Use it when you wait for a screen to come back, or need to know when one ' +
      'drops. Each call replaces the list before it. Every device starts with an empty ' +
      'list, which wakes you on neither, and device.list shows each list.',
    input: watchInput,
    output: watchOutput,
    declaration: {
      ...deviceDeclaration,
      effects: ['schedule'],
      results: { wake: 'owner_data', refused: 'owner_data', message: 'owner_data' },
    },
    execution: 'direct',
    run: async (call, context) => {
      const input = call.input;

      const device = await readDeviceByShortID(options.log.writer.db, input.device);

      if (device === null) {
        return { status: 'ok', ...refuseDevice('UNKNOWN_DEVICE') };
      }

      const wake = [...new Set(input.wake)];

      await withWriteTransaction(options.log.writer, (tx) =>
        writeRecordsInTransaction(tx, options.log, [
          {
            kind: deviceWatchSetCodec.kind,
            definitions: options.definitions(),
            thread: context.run.thread,
            payload: deviceWatchSetCodec.encode({ device: device.deviceID, wake }),
          },
        ]),
      );

      return { status: 'ok', result: { wake } };
    },
  });
}
