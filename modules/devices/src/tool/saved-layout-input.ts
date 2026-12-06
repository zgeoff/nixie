import { z } from 'zod';
import { deviceInput } from './device-input';

const nameLimit = 64;

// The input shapes that the saved-layout tools share.
export const savedLayoutInput = {
  nameLimit,
  name: z
    .string()
    .min(1)
    .max(nameLimit)
    .describe(
      `The name of the saved layout, 1 to ${String(nameLimit)} characters, such as evening. Names belong to one device.`,
    ),
  device: deviceInput,
  refusalProperties: {
    refused: z.string().exactOptional().describe('the code of the refusal'),
    message: z.string().exactOptional(),
  },
};
