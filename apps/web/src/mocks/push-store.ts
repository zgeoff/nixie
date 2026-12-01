import { Collection } from '@msw/data';
import { z } from 'zod';

const subscriptions = new Collection({
  schema: z.object({ endpoint: z.string(), p256dh: z.string(), auth: z.string() }),
});

const keys = { publicKey: 'BG3mockVapidPublicKeyForTheStubAPI' };

// The web push subscriptions that the mock holds, and the VAPID public key that it hands out.
export const pushStore = {
  subscriptions,
  keys,
  reset: (): void => {
    subscriptions.clear();

    keys.publicKey = 'BG3mockVapidPublicKeyForTheStubAPI';
  },
};
