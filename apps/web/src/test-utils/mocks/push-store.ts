import { Collection } from '@msw/data';
import { z } from 'zod';

const subscriptions = new Collection({
  schema: z.object({ endpoint: z.string(), p256dh: z.string(), auth: z.string() }),
});

// the number of the next subscribe calls that fail before they write anything
const calls = { failuresLeft: 0 };
const keys = { publicKey: 'BG3mockVapidPublicKeyForTheStubAPI' };

// The web push subscriptions that the mock holds, and the VAPID public key that it hands out.
export const pushStore = {
  subscriptions,
  keys,
  calls,
  reset: (): void => {
    subscriptions.clear();

    calls.failuresLeft = 0;
    keys.publicKey = 'BG3mockVapidPublicKeyForTheStubAPI';
  },
};
