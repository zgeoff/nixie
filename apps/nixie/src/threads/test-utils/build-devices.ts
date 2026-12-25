import { defineFeature, field } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import { z } from 'zod';

// Declares the session a user's action comes from, whose ID here is the device's name, and sends the
// conversation words of its own, as a reminder does.
export function buildDevices() {
  const nudge = threads.messages.type({
    value: z.object({ atMs: field.time(), about: field.outsideText() }),
    pickShownAs: () => 'reminder',
    formatWords: (shown) => `It is ${String(shown.atMs)}. Remember: ${shown.about}`,
  });

  const kit = defineFeature<object>()({
    name: 'devices',
    subjects: { session: { shortIDPrefix: 'ses', forget: 'plain' } },
    migrations: [],
    uses: { messages: threads.messages.use({ nudge }) },
  });

  return { feature: kit.feature({ operations: {} }), messages: kit.uses.messages };
}
