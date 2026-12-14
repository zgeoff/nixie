import { wholeNumber } from '@heynixie/tools/definition';
import { z } from 'zod';
import { deviceInput } from './device-input';

export const regionInput = z.strictObject({
  device: deviceInput,
  region: z
    .string()
    .min(1)
    .describe('The name of a region of the layout, as device.list shows it, such as bin-day.'),
  instance: z
    .string()
    .min(1)
    .nullable()
    .describe(
      'The name or ID from widget.list, or null to clear the region and keep the instance.',
    ),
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
