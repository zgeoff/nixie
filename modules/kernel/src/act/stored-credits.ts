import { z } from 'zod';

const item = z.object({ type: z.string(), id: z.string() });

// The items that decided a ruling, as an event keeps them.
export const STORED_CREDITS = z.array(z.object({ item, version: z.number() }));
