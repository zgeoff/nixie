import { z } from 'zod';
import { WATCHED_EVENTS } from '../constants.ts';

// The whole set, so a change replaces it.
export const watchField = z.array(z.enum(WATCHED_EVENTS)).max(WATCHED_EVENTS.length);
