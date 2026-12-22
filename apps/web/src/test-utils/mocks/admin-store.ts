import { Collection } from '@msw/data';
import { z } from 'zod';
import type { AdminHealth } from '../../types';

// A stored model key as the mock keeps it. A test creates the slots a profile names.
const modelKeySchema = z.object({
  name: z.string(),
  profiles: z.array(z.string()).default([]),
  fingerprint: z.string().nullable().default(null),
  updatedAt: z.date().nullable().default(null),
});

const modelKeys = new Collection({ schema: modelKeySchema });

const noHealth: AdminHealth = {
  gateway: { state: 'off' },
  planLogins: { state: 'off' },
  backup: { state: 'off' },
};

// What the page reads for health. A test sets `current` to the health it needs.
const health: { current: AdminHealth } = { current: noHealth };

export const adminStore = {
  modelKeys,
  health,
  reset: (): void => {
    modelKeys.clear();

    health.current = noHealth;
  },
};
