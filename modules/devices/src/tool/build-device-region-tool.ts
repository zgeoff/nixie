import { defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import type { DeviceToolOptions } from './device-tool-options';
import { noteDeclaration } from './note-declaration';
import { readRegionCall } from './read-region-call';
import { refuseDevice } from './refuse-device';
import { regionInput } from './region-input';
import { writeRegion } from './write-region';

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
    description:
      "Puts content in one region of a device's layout, in place of what it shows, and " +
      'leaves the other regions as they are. The content is markdown, a stored image, a ' +
      'clock or countdown that the device keeps fresh, or a page of your own markup and ' +
      'script. Use it to fill a region that device.layout made. A page runs sealed, with no ' +
      'network but the URLs it declares. Its events come back to the conversation, ' +
      'device.send_to_page sends it messages, and device.preview shows its errors. A page ' +
      "that declares URLs waits for {{ owner.name }}'s review unless an allow rule covers " +
      'each host. It refuses a device that is offline or has its screen off.',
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
        ? { destinations: found.hosts, effects: ['read'] }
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
