import { deploymentReference } from '@heynixie/credentials';
import { z } from 'zod';

export const listenConfigSchema = z.strictObject({
  credential: deploymentReference,

  // the model that listens, the API's base URL, and the price of a call in millionths of a dollar:
  // a part for each second of the file, and a part for each call; each defaults to the listener
  // adapter's own value
  model: z.string().min(1).optional(),
  api_url: z.url({ protocol: /^https$/u }).optional(),
  price_micros_per_second: z.number().int().positive().optional(),
  price_micros_per_call: z.number().int().positive().optional(),
});

export type ListenConfig = z.infer<typeof listenConfigSchema>;
