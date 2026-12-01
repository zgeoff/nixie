import { deploymentReference } from '@heynixie/credentials';
import { z } from 'zod';

// The pattern of each VAPID key, as base64url text: 65 bytes for the public key, and 32 for the
// private key, which the settings entry holds.
export const vapidPublicKeySchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{87}$/u, 'a VAPID public key, as 87 base64url characters');

export const vapidPrivateKeySchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{43}$/u, 'a VAPID private key, as 43 base64url characters');

const pushSectionSchema = z.strictObject({
  client_url: z
    .url()
    .describe('The origin that the client is served from. Each notice links its proposals page.'),
  vapid_public_key: vapidPublicKeySchema.describe(
    'The VAPID public key that a browser subscribes with.',
  ),
  vapid_private_key: deploymentReference.describe(
    'The settings entry of the secrets file that holds the VAPID private key.',
  ),
  presence_seconds: z
    .int()
    .positive()
    .default(120)
    .describe('A client that showed nixie this recently holds a loud notice back.'),
  batch_seconds: z
    .int()
    .positive()
    .default(30)
    .describe('The triggers within this window make one notice.'),
});

export type PushSection = z.output<typeof pushSectionSchema>;

// The `channels` section. Its `push` section turns on web push notices to the installed app.
export const channelsSectionSchema = z.strictObject({ push: pushSectionSchema.optional() });
