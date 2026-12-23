import type { ActionID } from '@heynixie/kernel';
import { z } from 'zod';
import { bindingSchema } from '../binding/binding-schema.ts';
import { httpsURL, privateRange } from '../service/sign-in-schema.ts';

const providerSchema = z
  .strictObject({
    authorizeURL: httpsURL,
    tokenURL: httpsURL,
    revokeURL: httpsURL.exactOptional(),
    issuer: z.string().min(1).exactOptional(),
    namesNoIssuer: z.literal(true).exactOptional(),
  })
  .refine(
    (provider) => provider.issuer !== undefined || provider.namesNoIssuer === true,
    'a provider gives its issuer, or says that it names none',
  );

// A path of nixie's own pages, as a browser reads it, and never the address of another site.
const localPath = z
  .string()
  .refine(
    (path) =>
      path.startsWith('/') &&
      !/[\\\p{Cc}]/u.test(path) &&
      URL.parse(path, 'https://nixie.invalid')?.origin === 'https://nixie.invalid',
    "returnTo is a path of nixie's own, such as /settings/connections",
  );

// Strict when stored too: a field that nixie doesn't know may have narrowed where the token goes.
export const pendingSignInSchema = z.strictObject({
  actionID: z.custom<ActionID>((value) => typeof value === 'string'),
  verifier: z.string().min(1),
  redirectURI: z.string().min(1),
  provider: providerSchema,
  clientID: z.string().min(1),
  clientRef: z.string().min(1).exactOptional(),
  scopes: z.array(z.string().regex(/^\S+$/u, 'a scope is one word')),
  sites: bindingSchema,
  returnTo: localPath,
  replaces: z.string().min(1).exactOptional(),
  resource: z.string().min(1).exactOptional(),
  within: privateRange.exactOptional(),
});
