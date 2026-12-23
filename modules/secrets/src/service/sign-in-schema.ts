import { z } from 'zod';

const httpsURL = z
  .string()
  .refine((text) => URL.parse(text)?.protocol === 'https:', 'a sign-in goes only over https');

const httpsOrigin = httpsURL.refine(
  (text) => URL.parse(text)?.origin === text,
  'write a sign-in site as https://host, with nothing after',
);

// Strict for a stored sign-in too: a field that nixie doesn't know may have narrowed where the refresh
// token goes.
export const signInSchema = z.strictObject({
  tokenURL: httpsURL,
  authorizeURL: httpsURL.exactOptional(),
  revokeURL: httpsURL.exactOptional(),
  origins: z.array(httpsOrigin).min(1),
  clientID: z.string().min(1),
  clientSecret: z.string().min(1).exactOptional(),
  format: z.enum(['form', 'json']).exactOptional(),
});
