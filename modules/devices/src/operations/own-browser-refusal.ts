import { z } from 'zod';

// Refuses whoever is not one of the user's own browsers, such as a wall screen.
export const ownBrowserRefusal = z.object({ kind: z.literal('wrong-session') });
