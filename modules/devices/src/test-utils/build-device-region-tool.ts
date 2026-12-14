import { defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import type { DeviceToolOptions } from '../tool/device-tool-options';
import { noteDeclaration } from '../tool/note-declaration';
import { readRegionCall } from '../tool/read-region-call';
import { refuseDevice } from '../tool/refuse-device';
import { writeRegion } from '../tool/write-region';
import { inlineRegionInput as regionInput } from './inline-region-input';

const regionOutput = z.strictObject({
  device: z.string().exactOptional(),
  region: z.string().exactOptional(),
  until: z.string().nullable().exactOptional(),
  refused: z.string().exactOptional().describe('the code of the refusal'),
  message: z.string().exactOptional(),
});

export function buildDeviceRegionTool(options: DeviceToolOptions): ToolDefinition {
  return defineTool({
    name: 'device.region',
    description: 'Seeds an inline page for renderer tests.',
    input: regionInput,
    output: regionOutput,
    declaration: {
      ...noteDeclaration,
      content: ['content'],
      results: {
        device: 'owner_data',
        region: 'owner_data',
        until: 'owner_data',
        refused: 'owner_data',
        message: 'owner_data',
      },
    },
    execution: 'direct',
    prepare: async (input) => {
      // the registry checked the input against this schema before any hook runs
      const parsed = regionInput.safeParse(input);
      const found = parsed.success ? await readRegionCall(options, parsed.data) : null;

      if (found?.status === 'refused') {
        return refuseDevice(found.refusal);
      }

      // A page that declares fetches names the host of each as a destination of a read, so the
      // rules judge the hosts when the call is made. A layout set after the call was queued is
      // refused when the call runs, by its sequence.
      return found?.status === 'ready' && found.hosts.length > 0
        ? { destinations: found.hosts, effects: ['note', 'read'] }
        : { destinations: [] };
    },
    run: async (call, context) => {
      const found = await readRegionCall(options, call.input);

      if (found.status === 'invalid') {
        return { status: 'error', message: found.message };
      }

      if (found.status === 'refused') {
        return { status: 'ok', ...refuseDevice(found.refusal) };
      }

      const untilMs =
        found.arguments.minutes === undefined
          ? null
          : options.clock.now() + found.arguments.minutes * 60_000;

      const written = await writeRegion(options, {
        deviceID: found.device.deviceID,
        thread: context.run.thread,
        callSequence: context.callSequence,
        region: found.region.name,
        content: found.content,
        fetches: found.fetches,
        untilMs,
        onEnd: found.arguments.then ?? 'blank',
      });

      if (written === null) {
        return { status: 'ok', ...refuseDevice('UNKNOWN_REGION') };
      }

      return {
        status: 'ok',
        result: {
          device: found.device.deviceID,
          region: found.region.name,
          until: untilMs === null ? null : new Date(untilMs).toISOString(),
        },
      };
    },
  });
}
