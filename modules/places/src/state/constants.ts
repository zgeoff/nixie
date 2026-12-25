import { z } from 'zod';

export const STORED_LEVEL = z.enum(['known', 'blocked']);
export const STORED_NAME = z.string().nullable();
