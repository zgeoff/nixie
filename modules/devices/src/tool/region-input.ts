import {
  clockFormats,
  refreshMinutesRange,
  regionFetchesLimit,
  regionHTMLLimit,
  regionImagesLimit,
  regionMarkdownLimit,
  regionPackagesLimit,
} from '@heynixie/contract';
import { wholeNumber } from '@heynixie/tools/definition';
import { z } from 'zod';
import { deviceInput } from './device-input';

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
        refreshMinutes: wholeNumber()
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
    markdown: z
      .string()
      .min(1)
      .max(regionMarkdownLimit)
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
    html: z
      .string()
      .min(1)
      .max(regionHTMLLimit)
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

// The input of device.region.
export const regionInput = z.strictObject({
  device: deviceInput,
  region: z
    .string()
    .min(1)
    .describe('The name of a region of the layout, as device.list shows it, such as bin-day.'),
  content: contentSchema,
  minutes: wholeNumber()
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
