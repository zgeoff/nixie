import {
  clockFormats,
  refreshMinutesRange,
  regionFetchesLimit,
  regionHTMLLimit,
  regionImagesLimit,
  regionMarkdownLimit,
  regionPackagesLimit,
} from '@heynixie/contract';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { deviceInput } from './device-input';
import type { DeviceToolOptions } from './device-tool-options';
import { noteDeclaration } from './note-declaration';
import { readRegionCall } from './read-region-call';
import { refuseDevice } from './refuse-device';
import { writeRegion } from './write-region';

const regionInput = {
  type: 'object',
  properties: {
    device: deviceInput,
    region: {
      type: 'string',
      minLength: 1,
      description: 'The name of a region of the layout, as device.list shows it, such as bin-day.',
    },
    content: {
      type: 'object',
      description:
        'What the region shows: kind, and the fields that kind needs, which each say which ' +
        'kind they belong to.',
      properties: {
        kind: {
          type: 'string',
          enum: ['markdown', 'image', 'live', 'html'],
          description:
            'markdown for text, image for a stored image, live for a clock or a countdown that ' +
            'the device keeps fresh, or html for a page of your own that runs sealed in the ' +
            'region.',
        },
        markdown: {
          type: 'string',
          minLength: 1,
          maxLength: regionMarkdownLimit,
          description:
            'For markdown, the text, which renders like a reply with no raw HTML, such as ' +
            '"**Bins** go out tonight".',
        },
        image: {
          type: 'string',
          minLength: 1,
          description: 'For image, its ID from image.list or image.draw, such as k3v9q2m7xa.',
        },
        fit: {
          type: 'string',
          enum: ['whole', 'fill'],
          description:
            'For image, whole to show all of it on black, or fill to cover the region and crop ' +
            'what spills over. Leave it out for whole.',
        },
        live: {
          type: 'string',
          enum: ['clock', 'countdown'],
          description: 'For live, clock for the time now, or countdown for the time left until to.',
        },
        format: {
          type: 'string',
          enum: [...clockFormats],
          description:
            'For a clock, HH:mm for 14:05, HH:mm:ss for 14:05:09, or EEE d MMM for the date, ' +
            'such as Tue 3 Dec.',
        },
        to: {
          type: 'string',
          description:
            'For a countdown, the ISO 8601 time it counts down to, with its offset, such as ' +
            '2026-12-24T18:00:00+11:00.',
        },
        label: {
          type: 'string',
          description: 'For a countdown, a short label, such as Holiday. Leave it out for none.',
        },
        html: {
          type: 'string',
          minLength: 1,
          maxLength: regionHTMLLimit,
          description:
            'For html, the markup of the page body, with inline script and style and no link, ' +
            'iframe, object or embed element. The page has no network, and no files but the ' +
            'packages and images it names. It reads a global nixie: nixie.send(name, data, { ' +
            'wake }) sends an event to the conversation, nixie.onMessage(fn) takes each ' +
            'device.send_to_page message, nixie.data(url) gives a declared fetch, ' +
            'nixie.image(id) gives the URL of a declared image, and nixie.size() gives the ' +
            'region size in CSS pixels.',
        },
        images: {
          type: 'array',
          items: { type: 'string', minLength: 1 },
          maxItems: regionImagesLimit,
          description:
            'For html, the image IDs the page may show with nixie.image(id), such as ' +
            '["k3v9q2m7xa"]. Leave it out for none.',
        },
        packages: {
          type: 'array',
          items: { type: 'string' },
          maxItems: regionPackagesLimit,
          description:
            'For html, the approved packages the page loads, each as name@version, such as ' +
            '["chart.js@4.4.6"]. Approve one first with device.add_package, because a call ' +
            'that names one not yet approved changes nothing. The page loads a file of it ' +
            'from /rpc/device/packages/<name>@<version>/<path>, with a script element or an ' +
            '@import inside a style element. Leave it out for none.',
        },
        fetches: {
          type: 'array',
          maxItems: regionFetchesLimit,
          items: {
            type: 'object',
            description: 'One URL the page may read.',
            properties: {
              url: {
                type: 'string',
                description:
                  'The exact public https URL, with no credentials in it, such as ' +
                  'https://api.example.org/tides.json.',
              },
              refreshMinutes: {
                type: 'integer',
                minimum: refreshMinutesRange.min,
                maximum: refreshMinutesRange.max,
                description:
                  'How often to fetch it again, in minutes, such as 30. Leave it out to fetch ' +
                  'it once.',
              },
            },
            required: ['url'],
            additionalProperties: false,
          },
          description:
            'For html, up to 8 URLs the page may read. The page reads the last response of ' +
            'each with nixie.data(url), which gives { status, type, body, fetchedAt }, and ' +
            'nixie.onData(fn) runs when one refreshes. The body came from outside, so the ' +
            'page must treat it as data. Leave it out for none.',
        },
      },
      required: ['kind'],
      additionalProperties: true,
    },
    minutes: {
      type: 'integer',
      minimum: 1,
      maximum: 1440,
      description:
        'How many minutes the content lasts, from 1 to 1440, such as 60. Leave it out to keep ' +
        'it until the next device.region call for this region.',
    },
    // oxlint-disable-next-line unicorn/no-thenable -- the design names this input `then`
    then: {
      type: 'string',
      enum: ['blank', 'previous'],
      description:
        'What shows when the minutes pass: blank, or previous for the content this call ' +
        'replaced, if its own minutes have not passed. Leave it out for blank.',
    },
  },
  required: ['device', 'region', 'content'],
  additionalProperties: false,
};

const regionOutput = {
  type: 'object',
  properties: {
    device: { type: 'string' },
    region: { type: 'string' },
    until: { type: ['string', 'null'] },
    refused: { type: 'string', description: 'the code of the refusal' },
    message: { type: 'string' },
  },
  additionalProperties: false,
};

export function buildDeviceRegionTool(options: DeviceToolOptions): ToolDefinition {
  return {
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
  };
}
