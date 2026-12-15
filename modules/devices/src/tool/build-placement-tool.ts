import { defineResolvedTool } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { readWidgetPlacement } from '../widget/read-widget-placement';
import { clearRegion } from './clear-region';
import { deviceDeclaration } from './device-declaration';
import type { DeviceToolOptions } from './device-tool-options';
import { readRegionCall } from './read-region-call';
import { refuseDevice } from './refuse-device';
import { regionInput } from './region-input';
import { writeRegion } from './write-region';

const boundInput = regionInput.extend({ revision: z.string().nullable() });

export function buildPlacementTool(options: DeviceToolOptions): ToolDefinition {
  return defineResolvedTool({
    name: 'device.region',
    description:
      "Places a widget instance in one region of a device layout and returns when the placement ends. Use widget.instantiate to make an instance and widget.set_inputs to change it everywhere. This doesn't notify {{ owner.name }}, and they may not be looking at the screen.",
    input: regionInput,
    runInput: boundInput,
    output: z.strictObject({
      device: z.string().exactOptional(),
      region: z.string().exactOptional(),
      instance: z.string().nullable().exactOptional(),
      until: z.string().nullable().exactOptional(),
      refused: z.string().exactOptional(),
      message: z.string().exactOptional(),
    }),
    declaration: {
      ...deviceDeclaration,
      effects: ['write'],
      results: {
        device: 'owner_data',
        region: 'owner_data',
        instance: 'owner_data',
        until: 'owner_data',
        refused: 'owner_data',
        message: 'owner_data',
      },
    },
    execution: 'direct',
    resolveInput: async (input) => {
      const parsed = regionInput.safeParse(input);

      if (!parsed.success) {
        return { status: 'error', message: z.prettifyError(parsed.error) };
      }

      if (parsed.data.instance === null) {
        return { status: 'ok', input: { ...input, revision: null } };
      }

      const placement = await readWidgetPlacement(options.log, parsed.data.instance);

      if (!placement) {
        return {
          status: 'error',
          message: 'No published instance matches. Use widget.list to find one.',
        };
      }

      return {
        status: 'ok',
        input: { ...input, instance: placement.instance, revision: placement.revision },
      };
    },
    prepare: async (input) => {
      const parsed = boundInput.safeParse(input);

      if (!parsed.success) {
        return refuseDevice('INVALID', z.prettifyError(parsed.error));
      }

      if (parsed.data.instance === null) {
        return { destinations: [] };
      }

      const found = await readPlacement(options, parsed.data.instance, parsed.data);

      if (found.status === 'refused') {
        return refuseDevice(found.refusal);
      }

      if (found.status === 'invalid') {
        return refuseDevice('INVALID', found.message);
      }

      return found.hosts.length > 0
        ? { destinations: found.hosts, effects: ['write', 'fetch'] }
        : { destinations: [] };
    },
    run: async (call, context) => {
      const input = call.input;
      const instance = input.instance;
      const region = input.region;
      const device = input.device;
      const revision = input.revision;

      if (instance === null) {
        const refused = await clearRegion(options, device, region, context.callSequence);

        return refused
          ? { status: 'ok', ...refuseDevice(refused) }
          : { status: 'ok', result: { device, region, instance: null, until: null } };
      }

      const found = await readPlacement(options, instance, input);

      if (found.status === 'invalid') {
        return { status: 'error', message: found.message };
      }

      if (found.status === 'refused') {
        return { status: 'ok', ...refuseDevice(found.refusal) };
      }

      if (revision === null) {
        return { status: 'ok', ...refuseDevice('WIDGET_CHANGED') };
      }

      const untilMs =
        input.minutes === undefined ? null : options.clock.now() + input.minutes * 60_000;

      const written = await writeRegion(options, {
        deviceID: found.device.deviceID,
        thread: context.run.thread,
        callSequence: context.callSequence,
        region,
        content: found.content,
        placement: { instance, revision },
        fetches: found.fetches,
        untilMs,
        onEnd: input.then ?? 'blank',
      });

      if (!written) {
        return { status: 'ok', ...refuseDevice('PLACEMENT_CHANGED') };
      }

      return {
        status: 'ok',
        result: {
          device: found.device.deviceID,
          region,
          instance,
          until: untilMs === null ? null : new Date(untilMs).toISOString(),
        },
      };
    },
  });
}

async function readPlacement(
  options: DeviceToolOptions,
  instance: string,
  input: z.output<typeof boundInput>,
) {
  const placement = await readWidgetPlacement(options.log, instance);

  if (!placement || placement.revision !== input.revision || placement.instance !== instance) {
    return { status: 'refused', refusal: 'WIDGET_CHANGED' } as const;
  }

  return readRegionCall(options, { ...input, content: placement.content });
}
