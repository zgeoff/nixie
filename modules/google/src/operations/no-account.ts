import { z } from 'zod';

export const noAccount = z.object({ kind: z.literal('no-account') });
export const NO_ACCOUNT_WORDS = 'nixie has no such Google account.';
