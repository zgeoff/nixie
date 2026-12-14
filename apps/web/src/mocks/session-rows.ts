import { faker } from '@faker-js/faker';
import { Collection } from '@msw/data';
import { z } from 'zod';

export const sessionRows = new Collection({
  schema: z.object({
    lockGeneration: z.number().default(0),
    locked: z.boolean().default(false),
    idleMs: z.number().nullable().default(null),
    idleUntilMs: z.number().nullable().default(null),
    createdAt: z.date().default(() => faker.date.recent()),
    deviceID: z.string().default(() => faker.string.alphanumeric(10)),
    deviceName: z.string().default(() => faker.commerce.productName()),
    lastUsedAt: z.date().default(() => faker.date.recent()),
    revokedAt: z.date().nullable().default(null),
    sessionID: z.uuid().default(() => faker.string.uuid()),
    token: z.string().default(() => faker.string.alphanumeric(43)),
  }),
});
