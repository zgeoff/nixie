import { boundedText } from '@heynixie/tools/definition';
import { z } from 'zod';
import { deviceInput } from './device-input';

const nameLimit = 64;

// The input shapes that the saved-layout tools share.
export const savedLayoutInput = {
  nameLimit,
  name: boundedText({ minLength: 1, maxLength: nameLimit }).describe(
    `The name of the saved layout, 1 to ${String(nameLimit)} characters, such as evening. Names belong to one device.`,
  ),
  device: deviceInput,
  refusalProperties: {
    refused: z.string().exactOptional().describe('the code of the refusal'),
    message: z.string().exactOptional(),
  },
};
