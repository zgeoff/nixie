import { z } from 'zod';

export const httpsURL = z
  .string()
  .refine((text) => URL.parse(text)?.protocol === 'https:', 'a sign-in goes only over https');

const httpsOrigin = httpsURL.refine(
  (text) => URL.parse(text)?.origin === text,
  'write a sign-in site as https://host, with nothing after',
);

export const privateRange = z.cidrv4().or(z.cidrv6());

// Strict: a field that nixie doesn't know may have narrowed where the refresh token goes.
export const keptSignInSchema = z.strictObject({
  tokenURL: httpsURL,
  authorizeURL: httpsURL.exactOptional(),
  revokeURL: httpsURL.exactOptional(),
  origins: z.array(httpsOrigin).min(1),
  clientID: z.string().min(1),
  clientRef: z.string().min(1).exactOptional(),
  clientSecret: z.string().min(1).exactOptional(),
  format: z.enum(['form', 'json']).exactOptional(),
  resource: z.string().min(1).exactOptional(),
  within: privateRange.exactOptional(),
  account: z.strictObject({ issuer: z.string(), subject: z.string() }).exactOptional(),
});
