import { defineResolvedTool } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { readDeviceByShortID } from '../device/read-device-by-short-id';
import { readLayoutBindings } from '../layout/read-layout-bindings';
import { readSavedLayouts } from '../layout/read-saved-layouts';
import { deviceDeclaration } from './device-declaration';
import type { DeviceToolOptions } from './device-tool-options';
import { formatSavedNames } from './format-saved-names';
import { pickLayoutRefusal } from './pick-layout-refusal';
import { refuseDevice } from './refuse-device';
import { savedLayoutInput } from './saved-layout-input';
import { writeLayoutRestore } from './write-layout-restore';

const inputSchema = z.strictObject({
  device: savedLayoutInput.device,
  name: savedLayoutInput.name,
});

const binding = z.object({
  region: z.string(),
  instance: z.string(),
  revision: z.string(),
  hosts: z.array(z.string()),
});

const resolvedSchema = inputSchema.extend({ placements: z.array(binding) });

const outputSchema = z.strictObject({
  device: z.string().exactOptional(),
  name: z.string().exactOptional(),
  regions: z.array(z.string()).exactOptional(),
  emptied: z
    .array(z.string())
    .exactOptional()
    .describe('the regions that came back blank because their content was forgotten'),
  ...savedLayoutInput.refusalProperties,
});

export function buildDeviceLayoutRestoreTool(options: DeviceToolOptions): ToolDefinition {
  return defineResolvedTool({
    name: 'device.layout_restore',
    description:
      'Puts a saved layout back on a device in one call, with its grid and the latest inputs and code of each widget it ' +
      'referenced when saved, in place of the layout the device holds. Use it to switch ' +
      'to a layout that device.layout_save kept, and find the names with ' +
      'device.list_layouts. A region whose content was forgotten, or whose minutes ran out, ' +
      'since the save comes back blank, and emptied names it. It refuses a device that is ' +
      'offline or has its screen off.',
    input: inputSchema,
    runInput: resolvedSchema,
    resolveInput: async (input) => {
      const parsed = inputSchema.safeParse(input);

      if (!parsed.success) {
        return { status: 'error', message: z.prettifyError(parsed.error) };
      }

      const saved = await readSavedLayouts(options.log.writer.db, parsed.data.device);

      const layout = saved.find((item) => item.name === parsed.data.name);

      return {
        status: 'ok',
        input: {
          ...input,
          placements: await readLayoutBindings(options.log, layout, options.clock.now()),
        },
      };
    },
    prepare: (input) => {
      const parsed = resolvedSchema.safeParse(input);

      if (!parsed.success) {
        return Promise.resolve(refuseDevice('INVALID', z.prettifyError(parsed.error)));
      }

      const destinations = [...new Set(parsed.data.placements.flatMap((item) => item.hosts))];

      if (destinations.length === 0) {
        return Promise.resolve({ destinations });
      }

      return Promise.resolve({ destinations, effects: ['write', 'fetch'] });
    },
    output: outputSchema,
    declaration: {
      ...deviceDeclaration,
      effects: ['write'],
      results: {
        device: 'owner_data',
        name: 'owner_data',
        regions: 'owner_data',
        emptied: 'owner_data',
        refused: 'owner_data',
        message: 'owner_data',
      },
    },
    execution: 'direct',
    run: async (call, context) => {
      const input = call.input;

      const device = await readDeviceByShortID(options.log.writer.db, input.device);

      const refusal = pickLayoutRefusal({
        device,
        parsed: null,
        isOnline: options.streams.isOnline(input.device),
      });

      if (refusal !== null || device === null) {
        return {
          status: 'ok',
          ...refuseDevice(refusal?.code ?? 'UNKNOWN_DEVICE', refusal?.detail),
        };
      }

      const outcome = await writeLayoutRestore(options, {
        deviceID: device.deviceID,
        thread: context.run.thread,
        name: input.name,
        placements: input.placements,
      });

      if (outcome.status === 'changed') {
        return { status: 'ok', ...refuseDevice('PLACEMENT_CHANGED') };
      }

      if (outcome.status === 'unknown') {
        return {
          status: 'ok',
          ...refuseDevice(
            'UNKNOWN_LAYOUT',
            `This device has no saved layout named ${input.name}. ${formatSavedNames(outcome.names)}`,
          ),
        };
      }

      return {
        status: 'ok',
        result: {
          device: device.deviceID,
          name: input.name,
          regions: [...outcome.regions],
          emptied: [...outcome.emptied],
        },
      };
    },
  });
}
