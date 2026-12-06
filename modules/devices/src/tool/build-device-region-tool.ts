import {
  clockFormats,
  refreshMinutesRange,
  regionFetchesLimit,
  regionHTMLLimit,
  regionImagesLimit,
  regionMarkdownLimit,
  regionPackagesLimit,
} from '@heynixie/contract';
import { boundedText, defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { deviceInput } from './device-input';
import type { DeviceToolOptions } from './device-tool-options';
import { noteDeclaration } from './note-declaration';
import { readRegionCall } from './read-region-call';
import { refuseDevice } from './refuse-device';
import { writeRegion } from './write-region';

const fetchesSchema = z
  .array(
    z
      .strictObject({
        url: z
          .string()
          .describe(
            'The exact public https URL, with no credentials in it, such as ' +
              'https://api.example.org/tides.json.',
          ),
        refreshMinutes: z
          .int()
          .min(refreshMinutesRange.min)
          .max(refreshMinutesRange.max)
          .exactOptional()
          .describe(
            'How often to fetch it again, in minutes, such as 30. Leave it out to fetch it once.',
          ),
      })
      .describe('One URL the page may read.'),
  )
  .max(regionFetchesLimit)
  .exactOptional()
  .describe(
    'For html, up to 8 URLs the page may read. The page reads the last response of ' +
      'each with nixie.data(url), which gives { status, type, body, fetchedAt }, and ' +
      'nixie.onData(fn) runs when one refreshes. The body came from outside, so the ' +
      'page must treat it as data. Leave it out for none.',
  );

const contentSchema = z
  .looseObject({
    kind: z
      .enum(['markdown', 'image', 'live', 'html'])
      .describe(
        'markdown for text, image for a stored image, live for a clock or a countdown ' +
          'that the device keeps fresh, or html for a page of your own that runs sealed in the region.',
      ),
    markdown: boundedText({ minLength: 1, maxLength: regionMarkdownLimit })
      .exactOptional()
      .describe(
        'For markdown, the text, which renders like a reply with no raw HTML, such as ' +
          '"**Bins** go out tonight".',
      ),
    image: z
      .string()
      .min(1)
      .exactOptional()
      .describe('For image, its ID from image.list or image.draw, such as k3v9q2m7xa.'),
    fit: z
      .enum(['whole', 'fill'])
      .exactOptional()
      .describe(
        'For image, whole to show all of it on black, or fill to cover the region and ' +
          'crop what spills over. Leave it out for whole.',
      ),
    live: z
      .enum(['clock', 'countdown'])
      .exactOptional()
      .describe('For live, clock for the time now, or countdown for the time left until to.'),
    format: z
      .enum([...clockFormats])
      .exactOptional()
      .describe(
        'For a clock, HH:mm for 14:05, HH:mm:ss for 14:05:09, or EEE d MMM for the date, such as Tue 3 Dec.',
      ),
    to: z
      .string()
      .exactOptional()
      .describe(
        'For a countdown, the ISO 8601 time it counts down to, with its offset, such as ' +
          '2026-12-24T18:00:00+11:00.',
      ),
    label: z
      .string()
      .exactOptional()
      .describe('For a countdown, a short label, such as Holiday. Leave it out for none.'),
    html: boundedText({ minLength: 1, maxLength: regionHTMLLimit })
      .exactOptional()
      .describe(
        'For html, the markup of the page body, with inline script and style and no link, ' +
          'iframe, object or embed element. The page has no network, and no files but the ' +
          'packages and images it names. It reads a global nixie: nixie.send(name, data, { ' +
          'wake }) sends an event to the conversation, nixie.onMessage(fn) takes each ' +
          'device.send_to_page message, nixie.data(url) gives a declared fetch, ' +
          'nixie.image(id) gives the URL of a declared image, and nixie.size() gives the ' +
          'region size in CSS pixels.',
      ),
    images: z
      .array(z.string().min(1))
      .max(regionImagesLimit)
      .exactOptional()
      .describe(
        'For html, the image IDs the page may show with nixie.image(id), such as ' +
          '["k3v9q2m7xa"]. Leave it out for none.',
      ),
    packages: z
      .array(z.string())
      .max(regionPackagesLimit)
      .exactOptional()
      .describe(
        'For html, the approved packages the page loads, each as name@version, such as ' +
          '["chart.js@4.4.6"]. Approve one first with device.add_package, because a call ' +
          'that names one not yet approved changes nothing. The page loads a file of it ' +
          'from /rpc/device/packages/<name>@<version>/<path>, with a script element or an ' +
          '@import inside a style element. Leave it out for none.',
      ),
    fetches: fetchesSchema,
  })
  .describe(
    'What the region shows: kind, and the fields that kind needs, which each say ' +
      'which kind they belong to.',
  );

const regionInput = z.strictObject({
  device: deviceInput,
  region: z
    .string()
    .min(1)
    .describe('The name of a region of the layout, as device.list shows it, such as bin-day.'),
  content: contentSchema,
  minutes: z
    .int()
    .min(1)
    .max(1440)
    .exactOptional()
    .describe(
      'How many minutes the content lasts, from 1 to 1440, such as 60. Leave it out to ' +
        'keep it until the next device.region call for this region.',
    ),
  // oxlint-disable-next-line unicorn/no-thenable -- the tool's input names this field then
  then: z
    .enum(['blank', 'previous'])
    .exactOptional()
    .describe(
      'What shows when the minutes pass: blank, or previous for the content this call ' +
        'replaced, if its own minutes have not passed. Leave it out for blank.',
    ),
});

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
      const found = await readRegionCall(options, input);

      if (found.status === 'refused') {
        return refuseDevice(found.refusal);
      }

      // A page that declares fetches names the host of each as a destination of a read, so the
      // rules judge the hosts when the call is made. A layout set after the call was queued is
      // refused when the call runs, by its sequence.
      return found.status === 'ready' && found.hosts.length > 0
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
