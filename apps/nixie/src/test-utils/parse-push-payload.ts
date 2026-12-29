import type { PushPayload } from '@heynixie/notifications';
import { z } from 'zod';

const pushPayload = z.strictObject({
  text: z.string(),
  link: z.string(),
  isLoud: z.boolean(),
  tag: z.string().exactOptional(),
});

// What a browser reads out of a push, which holds these and nothing else.
export function parsePushPayload(value: unknown): PushPayload {
  return pushPayload.parse(value);
}
