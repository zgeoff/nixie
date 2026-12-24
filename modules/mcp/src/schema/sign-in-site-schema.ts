import { z } from 'zod';

export const signInSiteSchema = z.object({
  issuer: z.string(),
  authorizeURL: z.string(),
  tokenURL: z.string(),

  // null for a site that can't be told that a sign-in ended.
  revokeURL: z.string().nullable(),
});
