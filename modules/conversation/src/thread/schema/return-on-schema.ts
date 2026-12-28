import { z } from 'zod';

export const returnOnSchema = z.enum(['wake', 'next-turn', 'none'], {
  error: 'set returnOn to wake, next-turn or none, or leave it out',
});
