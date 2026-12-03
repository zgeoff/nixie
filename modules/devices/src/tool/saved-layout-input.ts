import { deviceInput } from './device-input';

const nameLimit = 64;

// The input shapes that the saved-layout tools share.
export const savedLayoutInput = {
  nameLimit,
  name: {
    type: 'string',
    minLength: 1,
    maxLength: nameLimit,
    description: `The name of the saved layout, 1 to ${String(nameLimit)} characters, such as evening. Names belong to one device.`,
  },
  device: deviceInput,
  refusalProperties: {
    refused: { type: 'string', description: 'the code of the refusal' },
    message: { type: 'string' },
  },
};
