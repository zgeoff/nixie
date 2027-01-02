import type { EventMigration } from '@heynixie/kernel';
import { z } from 'zod';

const profileSchema = z.record(z.string(), z.json());
const pricedValues = z.looseObject({ profiles: z.record(z.string(), profileSchema) });

// A profile costs what its model is listed at, so a price saved on one goes.
export const dropSavedPrices: EventMigration = {
  name: 'drop-saved-prices',
  kinds: ['images.settings-changed'],
  up: (event) => {
    const read = pricedValues.safeParse(event.payload?.['values']);

    // A change of the default alone names no profile, and an erased event has no payload.
    if (!read.success) {
      return event;
    }

    const profiles = Object.fromEntries(
      Object.entries(read.data.profiles).map(([name, { dollars: _, ...profile }]) => [
        name,
        profile,
      ]),
    );

    return {
      clear: event.clear,
      payload: { ...event.payload, values: z.json().parse({ ...read.data, profiles }) },
    };
  },
};
