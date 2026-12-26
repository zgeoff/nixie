import { z } from 'zod';

export const httpsURL = z
  .string()
  .refine((text) => URL.parse(text)?.protocol === 'https:', 'a sign-in goes only over https');

const httpsOrigin = httpsURL.refine(
  (text) => URL.parse(text)?.origin === text,
  'write a sign-in site as https://host, with nothing after',
);

export const privateRange = z.cidrv4().or(z.cidrv6());

// What a feature gives with a value of its own. Strict, so it can't name another secret as the
// client's.
export const signInSchema = z.strictObject({
  tokenURL: httpsURL,
  authorizeURL: httpsURL.exactOptional(),
  revokeURL: httpsURL.exactOptional(),
  origins: z.array(httpsOrigin).min(1),
  clientID: z.string().min(1),
  clientSecret: z.string().min(1).exactOptional(),
  format: z.enum(['form', 'json']).exactOptional(),
  resource: z.string().min(1).exactOptional(),
  within: privateRange.exactOptional(),
  account: z.strictObject({ issuer: z.string(), subject: z.string() }).exactOptional(),
});

// Strict for a stored sign-in too: a field that nixie doesn't know may have narrowed where the refresh
// token goes.
export const keptSignInSchema = signInSchema.extend({
  clientRef: z.string().min(1).exactOptional(),
});
