import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { readDeviceByShortID } from '../device/read-device-by-short-id';
import { deviceWakeChangeSchema, deviceWatchSetCodec } from '../record/device-watch-set-codec';
import { deviceInput } from './device-input';
import type { DeviceToolOptions } from './device-tool-options';
import { noteDeclaration } from './note-declaration';
import { refuseDevice } from './refuse-device';

const watchInput = {
  type: 'object',
  properties: {
    device: deviceInput,
    wake: {
      type: 'array',
      items: { type: 'string', enum: ['online', 'offline'] },
      description:
        'The changes that wake you: online when the device connects, offline when it has been ' +
        'gone 60 seconds, such as ["online"]. Pass [] to be woken by neither.',
    },
  },
  required: ['device', 'wake'],
  additionalProperties: false,
};

const watchArguments = z.object({
  device: z.string(),
  wake: z.array(deviceWakeChangeSchema).max(2),
});

const watchOutput = {
  type: 'object',
  properties: {
    wake: { type: 'array', items: { type: 'string' } },
    refused: { type: 'string', description: 'the code of the refusal' },
    message: { type: 'string' },
  },
  additionalProperties: false,
};

export function buildDeviceWatchTool(options: DeviceToolOptions): ToolDefinition {
  return {
    name: 'device.watch',
    description:
      'Sets whether a device coming online or going offline wakes you, and returns the list ' +
      'it set. Use it when you wait for a screen to come back, or need to know when one ' +
      'drops. Each call replaces the list before it. Every device starts with an empty ' +
      'list, which wakes you on neither, and device.list shows each list.',
    input: watchInput,
    output: watchOutput,
    declaration: {
      ...noteDeclaration,
      results: { wake: 'owner_data', refused: 'owner_data', message: 'owner_data' },
    },
    execution: 'direct',
    run: async (call, context) => {
      const parsed = watchArguments.safeParse(call.input);

      if (!parsed.success) {
        return { status: 'error', message: z.prettifyError(parsed.error) };
      }

      const input = parsed.data;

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
  };
}
