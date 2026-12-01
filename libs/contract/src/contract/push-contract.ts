import { z } from 'zod';
import { signedIn } from './signed-in';

const notConfiguredErrors = {
  NOT_CONFIGURED: {
    message: 'This nixie has no web push settings, so it sends no notices',
    status: 409,
  },
} as const;

// A browser's push subscription, as PushSubscription.toJSON gives it. The endpoint belongs to the
// browser vendor's push service.
export const pushSubscriptionSchema = z.object({
  endpoint: z.url({ protocol: /^https$/u }).max(2048),
  keys: z.object({
    p256dh: z.string().min(1).max(256),
    auth: z.string().min(1).max(256),
  }),
});

export type PushSubscriptionInput = z.output<typeof pushSubscriptionSchema>;

export const pushContract = {
  // The VAPID public key that a browser subscribes with, or null when nixie sends no web push.
  readKey: signedIn.output(z.object({ publicKey: z.string().nullable() })),

  // Stores the subscription of the calling client's browser. A call with an endpoint that nixie
  // already holds replaces that subscription's keys.
  subscribe: signedIn
    .errors(notConfiguredErrors)
    .input(pushSubscriptionSchema)
    .output(z.object({})),
};

// What each push holds, as the service worker reads it: the notice's text and its link, and whether
// the notice alerts.
export interface PushNoticePayload {
  readonly text: string;
  readonly link: string;
  readonly isLoud: boolean;
}

export const pushNoticePayloadSchema = z.strictObject({
  text: z.string(),
  link: z.url(),
  isLoud: z.boolean(),
}) satisfies z.ZodType<PushNoticePayload>;
