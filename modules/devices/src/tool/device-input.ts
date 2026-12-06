import { z } from 'zod';

export const deviceInput = z
  .string()
  .min(1)
  .describe('The ID of the device, as device.list shows it in shortID, such as d4k8m2p6qa.');
